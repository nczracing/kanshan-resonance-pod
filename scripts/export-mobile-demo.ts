import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { ArticleRecord, ParagraphRecord, TimeCapsuleRecord } from '../src/lib/db';
import type { MobileDemoSeed } from '../src/lib/mobile-demo';
import { normalizeParagraphTextPreservingBreaks } from '../src/lib/text';

type SeedArticle = Pick<ArticleRecord, 'id' | 'title' | 'author_name' | 'author_badge' | 'source_url' | 'active_readers_count'> & {
  paragraphs: Array<Pick<ParagraphRecord, 'content' | 'resonance_count' | 'confused_count' | 'debate_count'> &
    MobileDemoSeed['viewpoints'][string] & {
      capsules: Array<Pick<TimeCapsuleRecord, 'signal_type' | 'content' | 'reader_alias'> & {
        is_verified_zhihu: boolean;
      }>;
    }>;
};

function exportSeed(destination: string) {
  const source = resolve('scripts/real_zhihu_articles.json');
  const articles = JSON.parse(readFileSync(source, 'utf8')) as SeedArticle[];
  const bundled: MobileDemoSeed = { articles: [], capsules: {}, viewpoints: {} };
  let capsuleId = 0;
  let paragraphCount = 0;

  for (const { paragraphs, ...article } of articles.sort((a, b) => b.active_readers_count - a.active_readers_count)) {
    const seenCapsules = new Set<string>();
    const seenParagraphs = new Map<string, ParagraphRecord>();
    paragraphs.forEach((input, seq_index) => {
      const content = normalizeParagraphTextPreservingBreaks(input.content);
      const hash = createHash('sha256').update(content, 'utf8').digest('hex').slice(0, 16);
      const id = `${article.id}_${hash}`;
      const previous = seenParagraphs.get(id);
      seenParagraphs.set(id, {
        id, article_id: article.id, seq_index, content,
        resonance_count: previous?.resonance_count ?? input.resonance_count,
        confused_count: previous?.confused_count ?? input.confused_count,
        debate_count: previous?.debate_count ?? input.debate_count,
      });

      bundled.viewpoints[id] = {
        support_quote: input.support_quote,
        support_author: input.support_author,
        counter_quote: input.counter_quote,
        counter_author: input.counter_author,
        source_tier: input.source_tier ?? 'prewarmed',
      };
      const capsules = bundled.capsules[id] ?? [];
      for (const capsule of input.capsules) {
        // The online seeder keeps the first occurrence of a comment within each article.
        if (seenCapsules.has(capsule.content)) continue;
        seenCapsules.add(capsule.content);
        capsules.unshift({
          ...capsule,
          id: ++capsuleId,
          paragraph_id: id,
          is_verified_zhihu: capsule.is_verified_zhihu ? 1 : 0,
          created_at: '',
        });
      }
      if (capsules.length) bundled.capsules[id] = capsules;
    });

    const blocks = Array.from(seenParagraphs.values()).sort((a, b) => a.seq_index - b.seq_index);
    paragraphCount += blocks.length;
    bundled.articles.push({
      article: { ...article, is_prewarmed: 1, is_ephemeral: 0, owner_key: '', created_at: '' },
      paragraphs: blocks,
    });
  }

  const output = resolve(destination);
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, JSON.stringify(bundled));
  console.log(`[mobile] ${bundled.articles.length} 篇文章，${paragraphCount} 个段落，${capsuleId} 条收录批注`);
}

const destination = process.argv[2];
if (!destination) throw new Error('用法: tsx scripts/export-mobile-demo.ts <output-path>');
exportSeed(destination);
