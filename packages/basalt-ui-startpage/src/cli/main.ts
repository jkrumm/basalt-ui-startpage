#!/usr/bin/env bun
import { run } from './run.ts'

const { code, stdout, stderr } = run(Bun.argv.slice(2))
if (stdout !== '') process.stdout.write(stdout)
if (stderr !== '') process.stderr.write(stderr)
process.exitCode = code
