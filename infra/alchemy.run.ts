// start.basalt-ui.com: the demo (apps/web, `bun run demo`, invented data) as static assets on a Cloudflare Worker
// through Alchemy. CI deploys it twice a day when it changed (.github/workflows/deploy-web.yml), after the build and its
// gate; the one stage is `prod`. There is no Worker code, no API and no stored state.
import * as Cloudflare from '@alchemy.run/cloudflare'
import * as Alchemy from 'alchemy'
import { adopt } from 'alchemy/AdoptPolicy'
import * as RemovalPolicy from 'alchemy/RemovalPolicy'
import * as Effect from 'effect/Effect'

export default Alchemy.Stack(
  'startpage-demo',
  { providers: Cloudflare.providers(), state: Cloudflare.state() },
  Effect.gen(function* () {
    const stage = yield* Alchemy.Stage
    const prod = stage === 'prod'

    const web = yield* Cloudflare.Worker('Web', {
      name: prod ? 'startpage-demo' : `startpage-demo-${stage}`,
      assets: { directory: 'apps/web/dist-demo' },
      compatibility: { date: '2026-12-01' },
      // The hostname is attached once by hand, not by the stack; workers.dev stays off on prod.
      workersDev: prod ? false : { enabled: true, previewsEnabled: false },
    }).pipe(adopt(prod), RemovalPolicy.retain(prod))

    return { url: web.url }
  }),
)
