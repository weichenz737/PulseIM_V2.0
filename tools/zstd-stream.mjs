import { createReadStream } from 'node:fs'
import { createZstdDecompress, constants } from 'node:zlib'
import { pipeline } from 'node:stream/promises'

try {
  await pipeline(createReadStream(process.argv[2]), createZstdDecompress({
    params: { [constants.ZSTD_d_windowLogMax]: 30 },
  }), process.stdout)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
