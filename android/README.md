# 看山同频舱 Android

APK 内置离线移动端页面。首次打开即可阅读内置文章、记录段落信号与批注，也能导入本地文本。海报可通过 Android 分享面板发送，或保存到系统文件选择器可访问的位置。

安装包要求 Android 7.0 或更新版本，以及设备上的 Android System WebView。仓库中的知乎在线功能由 Next.js 服务提供，可通过手机浏览器访问已部署的移动网页。

## 构建

先按项目说明生成 `mobile-dist`。使用 Python 3.10+、JDK 17+、Android SDK Platform 35 和 Build-Tools 35.0.1。`ANDROID_HOME` 指向 Android SDK，`JAVA_HOME` 指向 JDK。示例从包含 `mobile-dist` 和 `android` 的工程根目录运行。

```powershell
python android/build_apk.py --web mobile-dist --output kanshan-android.apk
```

也可用 `--android-sdk`、`--build-tools`、`--platform` 和 `--jdk` 显式指定各路径。默认在 Android 工程的 `local-signing/` 中生成并复用本地签名。需要在覆盖安装时保持原应用数据，应始终使用同一签名密钥。已有签名密钥可通过 `--keystore` 和 `--key-alias` 使用，密码从 `KANSHAN_ANDROID_STOREPASS` 与 `KANSHAN_ANDROID_KEYPASS` 环境变量读取。打包命令会校验 APK 签名、对齐、入口及内置页面文件。

`--debug-webview` 仅供通过 ADB 检查本地测试包。日常安装或分发时使用默认构建。
