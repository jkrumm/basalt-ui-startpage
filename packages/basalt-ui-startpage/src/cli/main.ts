#!/usr/bin/env bun
import { run } from './run.ts'

const { code, stdout, stderr } = await run(Bun.argv.slice(2), process.env)
if (stdout !== '') process.stdout.write(stdout)
if (stderr !== '') process.stderr.write(stderr)
process.exitCode = code
