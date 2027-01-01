import { Heading } from 'basalt-ui/page'
import { Button } from 'basalt-ui/ui/button'
import { Card } from 'basalt-ui/ui/card'
import { FormField } from 'basalt-ui/controls'
import { Input } from 'basalt-ui/ui/input'
import { Select } from 'basalt-ui/ui/select'
import { Check, Plug } from 'lucide-react'
import { useState, type FormEvent, type ReactElement } from 'react'
import { current, settings } from '../server.ts'
import { forgetStored } from '../store.ts'
import { allow, originOf, readPages, release, type PageChoice } from './connect.ts'

type Step =
  | { readonly at: 'address'; readonly error?: string }
  | { readonly at: 'connecting' }
  | { readonly at: 'page'; readonly server: string; readonly pages: readonly PageChoice[] }

async function connectTo(server: string, permitted: Promise<boolean>): Promise<Step> {
  if (!(await permitted)) {
    return { at: 'address', error: 'The browser gave no permission for that address.' }
  }
  const pages = await readPages(server)
  return typeof pages === 'string' ? { at: 'address', error: pages } : { at: 'page', server, pages }
}

/** Where the server is and which of its pages a new tab opens. */
export function Setup(): ReactElement {
  const [known] = useState(() => current())
  const [address, setAddress] = useState(known?.server ?? '')
  const [page, setPage] = useState(known?.page ?? '')
  const [step, setStep] = useState<Step>({ at: 'address' })

  const addressField = {
    state: {
      value: address,
      meta: { errors: step.at === 'address' && step.error !== undefined ? [step.error] : [] },
    },
    handleChange(next: string) {
      setAddress(next)
      setStep({ at: 'address' })
    },
    handleBlur() {},
  }
  const pageField = (value: string) => ({
    state: { value, meta: { errors: [] } },
    handleChange: (next: string) => setPage(next),
    handleBlur() {},
  })

  function connect(event: FormEvent) {
    event.preventDefault()
    const server = originOf(address)
    if (server === undefined) {
      setStep({ at: 'address', error: 'Enter the address of your server, such as https://<host>.' })
      return
    }
    // Asked before anything is awaited, while the press still counts.
    const permitted = allow(server)
    setStep({ at: 'connecting' })
    void connectTo(server, permitted).then(setStep)
  }

  function save(server: string, chosen: string) {
    if (known !== null) release(known.server, server)
    forgetStored()
    settings.set({ server, page: chosen })
    window.location.assign('/newtab.html')
  }

  // A page that is gone from the server reads as the first one.
  const chosen =
    step.at === 'page'
      ? (step.pages.find(({ value }) => value === page) ?? step.pages[0]!).value
      : ''

  return (
    <main className="flex flex-col items-center px-4 py-12">
      <Card className="w-full max-w-md">
        <form noValidate onSubmit={connect} className="flex flex-col gap-4">
          <Heading level={1}>New tabs</Heading>
          <FormField label="Server address" field={addressField}>
            {(bind) => (
              <Input
                {...bind}
                name="server"
                type="url"
                autoComplete="url"
                placeholder="https://<host>"
              />
            )}
          </FormField>
          {step.at === 'page' ? (
            <>
              <FormField label="Page a new tab opens" field={pageField(chosen)}>
                {(bind) => <Select {...bind} options={step.pages} />}
              </FormField>
              <Button variant="primary" onClick={() => save(step.server, chosen)}>
                <Check />
                Save and open
              </Button>
            </>
          ) : (
            <Button type="submit" variant="primary" loading={step.at === 'connecting'}>
              <Plug />
              Connect
            </Button>
          )}
        </form>
      </Card>
    </main>
  )
}
