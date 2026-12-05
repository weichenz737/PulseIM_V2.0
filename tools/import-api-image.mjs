import { readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { createZstdDecompress, constants } from 'node:zlib'
import { pipeline } from 'node:stream/promises'

const [archive, configPath] = process.argv.slice(2)
const config = JSON.parse(readFileSync(configPath, 'utf8'))
const args = ['import', '--platform', 'linux/amd64']
const change = value => args.push('--change', value)
for (const value of config.Env || []) change('ENV ' + value)
if (config.Entrypoint) change('ENTRYPOINT ' + JSON.stringify(config.Entrypoint))
if (config.Cmd) change('CMD ' + JSON.stringify(config.Cmd))
if (config.WorkingDir) change('WORKDIR ' + config.WorkingDir)
if (config.User) change('USER ' + config.User)
for (const [key, value] of Object.entries(config.Labels || {})) change('LABEL ' + key + '=' + JSON.stringify(value))
args.push('-', 'echoim-api:baseline-30020')
const child = spawn('docker', args, { stdio: ['pipe', 'inherit', 'inherit'] })
const completion = new Promise((resolve, reject) => {
  child.on('error', reject)
  child.on('exit', code => code === 0 ? resolve() : reject(new Error('Docker image import failed: ' + code)))
})
try {
  await Promise.all([completion, pipeline(createReadStream(archive), createZstdDecompress({
    params: { [constants.ZSTD_d_windowLogMax]: 30 },
  }), child.stdin)])
} catch (error) {
  child.kill()
  console.error(error.message)
  process.exitCode = 1
}
