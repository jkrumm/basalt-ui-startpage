/**
 * What Vite does not build by itself: `paint.js` (a classic script, so the first paint waits for no
 * module), the service worker with the list of the shell's files, and `commit.txt`.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { build, type Plugin, type ResolvedConfig } from 'vite'

const FIRST_FACES = /(nunito-sans|hubot-sans)-latin-(?!ext)[^/]*\.woff2$/

async function classicScript(
  config: ResolvedConfig,
  name: string,
  define: Record<string, string> = {},
): Promise<void> {
  await build({
    configFile: false,
    root: config.root,
    logLevel: 'warn',
    define,
    build: {
      outDir: config.build.outDir,
      emptyOutDir: false,
      copyPublicDir: false,
      lib: {
        entry: resolve(config.root, `src/${name}.ts`),
        formats: ['iife'],
        name: `startpage_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  })
}

async function filesUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true })
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .toSorted()
}

function commit(root: string): string {
  return (
    process.env['GIT_SHA'] ??
    execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
  )
}

export function clientFiles(): Plugin {
  let config: ResolvedConfig
  return {
    name: 'startpage:client-files',
    apply: 'build',
    configResolved(resolved) {
      config = resolved
    },
    transformIndexHtml: {
      order: 'post',
      handler: (_html, { bundle }) => [
        // The faces the page draws in, so the stored page is set in them and not swapped a moment later.
        ...Object.keys(bundle ?? {})
          .filter((file) => FIRST_FACES.test(file))
          .map((file) => ({
            tag: 'link',
            attrs: {
              rel: 'preload',
              as: 'font',
              type: 'font/woff2',
              href: `/${file}`,
              crossorigin: true,
            },
            injectTo: 'head' as const,
          })),
        // After `#root`, so the stored markup has somewhere to go before the first paint.
        { tag: 'script', attrs: { src: '/paint.js' }, injectTo: 'body' },
      ],
    },
    async closeBundle() {
      const out = resolve(config.root, config.build.outDir)
      await classicScript(config, 'paint')

      const files = (await filesUnder(out)).filter((file) => !file.endsWith('.map'))
      const version = createHash('sha256')
      for (const file of files) version.update(file).update(await readFile(join(out, file)))
      await classicScript(config, 'sw', {
        __SHELL__: JSON.stringify([
          '/',
          ...files.filter((file) => file !== 'index.html').map((file) => `/${file}`),
        ]),
        __VERSION__: JSON.stringify(version.digest('hex').slice(0, 16)),
      })

      await writeFile(join(out, 'commit.txt'), `${commit(config.root)}\n`)
    },
  }
}
