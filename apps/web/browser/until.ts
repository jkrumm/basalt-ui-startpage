/** Waits for an expression to be true in the page, and says what the page showed when it never was. */
export async function until(view: Bun.WebView, expression: string, ms = 15_000): Promise<void> {
  const end = Date.now() + ms
  while (!(await view.evaluate<boolean>(expression))) {
    if (Date.now() > end) {
      const page = await view.evaluate<string>(
        'location.href + " " + document.getElementById("root")?.textContent.slice(0, 120)',
      )
      throw new Error(`never true: ${expression}\nthe page: ${page}`)
    }
    await Bun.sleep(50)
  }
}
