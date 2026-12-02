"""Package the mobile web build and minimal Android host with standard SDK tools."""

import argparse
import hashlib
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile


ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
MIN_SDK = "24"
ANDROID_NS = "http://schemas.android.com/apk/res/android"
PACKAGE = "cn.kanshan.resonance"


def run(*args: Path | str, env=None) -> str:
    result = subprocess.run([str(arg) for arg in args], capture_output=True, env=env)
    stdout = result.stdout.decode("utf-8", errors="replace")
    if result.returncode:
        stderr = result.stderr.decode("utf-8", errors="replace")
        raise RuntimeError(f"{args[0]} failed with code {result.returncode}\n{stderr}{stdout}")
    return stdout


def executable(directory: Path | None, name: str) -> Path:
    filename = name + (".exe" if os.name == "nt" else "")
    location = directory / filename if directory else shutil.which(filename)
    if location is None or not Path(location).is_file():
        raise FileNotFoundError(f"Missing tool {filename}. Check the SDK and JDK paths.")
    return Path(location)


def write_manifest(target: Path, debug: bool) -> Path:
    source = SRC / "AndroidManifest.xml"
    if not debug:
        return source
    ET.register_namespace("android", ANDROID_NS)
    tree = ET.parse(source)
    tree.find("application").set(f"{{{ANDROID_NS}}}debuggable", "true")
    tree.write(target, encoding="utf-8", xml_declaration=True)
    return target


def compile_app(args, workspace, sdk_tools, platform, jdk_bin):
    aapt = executable(sdk_tools, "aapt2")
    java = executable(jdk_bin, "java")
    javac = executable(jdk_bin, "javac")
    resource_zip = workspace / "resources.zip"
    linked = workspace / "linked.apk"
    resource_sources = workspace / "resource-sources"
    resource_sources.mkdir()
    manifest = write_manifest(workspace / "AndroidManifest.xml", args.debug_webview)
    run(aapt, "compile", "--dir", SRC / "res", "-o", resource_zip)
    run(aapt, "link", "-o", linked, "--manifest", manifest, "-I", platform, "--java", resource_sources,
        resource_zip)
    classes = workspace / "classes"
    classes.mkdir()
    run(javac, "--release", "8", "-encoding", "UTF-8", "-Xlint:-options",
        "-classpath", platform, "-d", classes, *sorted((SRC / "java").rglob("*.java")),
        *sorted(resource_sources.rglob("*.java")))
    jar = workspace / "classes.jar"
    with zipfile.ZipFile(jar, "w", zipfile.ZIP_DEFLATED) as archive:
        for member in sorted(classes.rglob("*.class")):
            archive.write(member, member.relative_to(classes).as_posix())
    dex = workspace / "dex"
    dex.mkdir()
    run(java, "-cp", sdk_tools / "lib/d8.jar", "com.android.tools.r8.D8", "--release",
        "--min-api", MIN_SDK, "--lib", platform, "--output", dex, jar)
    return linked, dex / "classes.dex"


def add_web_files(linked, dex, web_dir, unsigned):
    files = {"assets/" + path.relative_to(web_dir).as_posix(): path
             for path in sorted(web_dir.rglob("*")) if path.is_file()}
    if "assets/index.html" not in files:
        raise FileNotFoundError(f"No web entry point found in {web_dir}")
    with zipfile.ZipFile(unsigned, "w") as target, zipfile.ZipFile(linked) as source:
        for info in source.infolist():
            target.writestr(info, source.read(info.filename))
        target.write(dex, "classes.dex", compress_type=zipfile.ZIP_DEFLATED)
        for name, path in files.items():
            target.write(path, name, compress_type=zipfile.ZIP_DEFLATED)
    return files


def sign_apk(args, sdk_tools, jdk_bin, unsigned, signed, aligned):
    keytool = executable(jdk_bin, "keytool")
    align = executable(sdk_tools, "zipalign")
    java = executable(jdk_bin, "java")
    signer = sdk_tools / "lib/apksigner.jar"
    run(align, "-f", "4", unsigned, aligned)

    env = os.environ.copy()
    key = args.keystore
    alias = args.key_alias
    if key is None:
        local_dir = ROOT / "local-signing"
        local_dir.mkdir(exist_ok=True)
        key = local_dir / "kanshan.p12"
        password_path = local_dir / "passphrase"
        if not key.is_file():
            password_path.write_text(secrets.token_urlsafe(40), encoding="ascii")
            run(keytool, "-genkeypair", "-storetype", "PKCS12", "-keystore", key,
                "-storepass:file", password_path, "-keypass:file", password_path,
                "-alias", alias, "-keyalg", "RSA", "-keysize", "3072", "-validity", "10000",
                "-dname", "CN=Kanshan Resonance Pod")
        env["KANSHAN_ANDROID_STOREPASS"] = password_path.read_text(encoding="ascii").strip()

    if not env.get("KANSHAN_ANDROID_STOREPASS"):
        raise ValueError("Set KANSHAN_ANDROID_STOREPASS for the supplied signing key")
    env.setdefault("KANSHAN_ANDROID_KEYPASS", env["KANSHAN_ANDROID_STOREPASS"])
    run(java, "-jar", signer, "sign", "--ks", key, "--ks-key-alias", alias,
        "--ks-pass", "env:KANSHAN_ANDROID_STOREPASS", "--key-pass", "env:KANSHAN_ANDROID_KEYPASS",
        "--min-sdk-version", MIN_SDK, "--v1-signing-enabled", "false", "--v2-signing-enabled", "true",
        "--v3-signing-enabled", "true", "--v4-signing-enabled", "false", "--out", signed, aligned, env=env)


def verify_apk(sdk_tools, jdk_bin, signed, files):
    java = executable(jdk_bin, "java")
    signer = sdk_tools / "lib/apksigner.jar"
    signature = run(java, "-jar", signer, "verify", "--verbose", signed)
    signature_older = run(java, "-jar", signer, "verify", "--verbose", "--min-sdk-version", MIN_SDK,
                          "--max-sdk-version", "27", signed)
    if "Verified using v3 scheme (APK Signature Scheme v3): true" not in signature:
        raise ValueError("APK Signature v3 verification failed")
    if "Verified using v2 scheme (APK Signature Scheme v2): true" not in signature_older:
        raise ValueError("APK Signature v2 verification failed")
    run(executable(sdk_tools, "zipalign"), "-c", "4", signed)
    badging = run(executable(sdk_tools, "aapt2"), "dump", "badging", signed)
    if (f"name='{PACKAGE}'" not in badging or f"name='{PACKAGE}.MainActivity'" not in badging
            or "uses-permission" in badging):
        raise ValueError("Unexpected manifest contents")
    with zipfile.ZipFile(signed) as archive:
        if archive.testzip() is not None:
            raise ValueError("APK integrity check failed")
        if set(name for name in archive.namelist() if name.startswith("assets/")) != set(files):
            raise ValueError("APK web asset inventory differs from the source build")
        for name, path in files.items():
            if archive.read(name) != path.read_bytes():
                raise ValueError(f"APK asset content mismatch for {name}")


def read_args():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--web", type=Path, help="mobile-dist with index.html and assets")
    parser.add_argument("--output", type=Path, help="signed APK destination")
    parser.add_argument("--android-sdk", type=Path, default=os.getenv("ANDROID_HOME") or os.getenv("ANDROID_SDK_ROOT"))
    parser.add_argument("--build-tools", type=Path, help="override SDK build-tools directory")
    parser.add_argument("--platform", type=Path, help="override Android 35 android.jar location")
    parser.add_argument("--jdk", type=Path, default=os.getenv("JAVA_HOME"))
    parser.add_argument("--keystore", type=Path, help="sign with an existing key (passwords via environment)")
    parser.add_argument("--key-alias", default="kanshan")
    parser.add_argument("--debug-webview", action="store_true", help="enable local WebView inspection for test builds")
    parser.add_argument("--compile-only", action="store_true", help="verify Android sources compile")
    args = parser.parse_args()
    if not args.compile_only and (not args.web or not args.output):
        parser.error("--web and --output are required when producing an APK")
    if not args.android_sdk and not (args.build_tools and args.platform):
        parser.error("provide --android-sdk or both --build-tools and --platform")
    return args


def main():
    args = read_args()
    sdk_tools = args.build_tools or args.android_sdk / "build-tools/35.0.1"
    platform = args.platform or args.android_sdk / "platforms/android-35/android.jar"
    jdk_bin = args.jdk / "bin" if args.jdk else None
    if not platform.is_file():
        raise FileNotFoundError(f"Android 35 android.jar was not found: {platform}")
    with tempfile.TemporaryDirectory(prefix="build-", dir=ROOT) as temporary:
        workspace = Path(temporary)
        linked, dex = compile_app(args, workspace, sdk_tools, platform, jdk_bin)
        if args.compile_only:
            print("Android resources, application code, and DEX compiled")
            return
        unsigned, aligned, signed = (workspace / name for name in ("unsigned.apk", "aligned.apk", "signed.apk"))
        files = add_web_files(linked, dex, args.web.resolve(), unsigned)
        sign_apk(args, sdk_tools, jdk_bin, unsigned, signed, aligned)
        verify_apk(sdk_tools, jdk_bin, signed, files)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(signed, args.output)
        print(f"APK verified, {len(files)} web files, {args.output.stat().st_size:,} bytes")
        print(f"SHA-256 {hashlib.sha256(args.output.read_bytes()).hexdigest()}")


if __name__ == "__main__":
    main()
