#!/usr/bin/env node
/**
 * skilldex 的命令行入口。
 * 真正的实现全在 lib/cli.js —— 这里只负责把结果写出去、定退出码。
 */
import process from 'node:process'

import { runCli } from '../lib/cli.js'

const argv = process.argv.slice(2)
const { code, output } = runCli(argv)
process.stdout.write(output + '\n')
process.exitCode = code
