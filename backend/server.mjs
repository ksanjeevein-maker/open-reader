import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const scriptPath = path.join(__dirname, 'tts.ps1')
const port = Number(process.env.OPEN_READER_SERVER_PORT ?? 4174)

const jsonHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    ...jsonHeaders,
    'Content-Type': 'application/json; charset=utf-8',
  })
  response.end(JSON.stringify(payload))
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    const chunks = []

    request.on('data', (chunk) => {
      chunks.push(chunk)
    })

    request.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8')
        resolve(raw ? JSON.parse(raw) : {})
      } catch (error) {
        reject(error)
      }
    })

    request.on('error', reject)
  })
}

function runPowerShell(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, ...args],
      {
        windowsHide: true,
      },
    )

    let stdout = ''
    let stderr = ''

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString()
    })

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString()
    })

    child.on('error', reject)

    child.on('close', (code) => {
      if (code === 0) {
        resolve(stdout.trim())
        return
      }

      reject(new Error(stderr.trim() || `PowerShell exited with code ${code}.`))
    })
  })
}

async function listVoices() {
  const output = await runPowerShell(['-Action', 'voices'])
  return JSON.parse(output)
}

async function synthesize(text, voiceName) {
  const outputPath = path.join(os.tmpdir(), `open-reader-${randomUUID()}.wav`)

  try {
    await runPowerShell([
      '-Action',
      'synthesize',
      '-OutputPath',
      outputPath,
      '-TextBase64',
      Buffer.from(text, 'utf8').toString('base64'),
      ...(voiceName ? ['-VoiceName', voiceName] : []),
    ])

    return await readFile(outputPath)
  } finally {
    await rm(outputPath, { force: true }).catch(() => undefined)
  }
}

const server = http.createServer(async (request, response) => {
  if (!request.url) {
    sendJson(response, 404, { error: 'Missing request URL.' })
    return
  }

  const url = new URL(request.url, `http://${request.headers.host}`)

  if (request.method === 'OPTIONS') {
    response.writeHead(204, jsonHeaders)
    response.end()
    return
  }

  if (request.method === 'GET' && url.pathname === '/api/health') {
    sendJson(response, 200, {
      ok: true,
      platform: process.platform,
      engine: 'windows-system-speech',
    })
    return
  }

  if (request.method === 'GET' && url.pathname === '/api/voices') {
    try {
      const voices = await listVoices()
      sendJson(response, 200, { voices })
    } catch (error) {
      sendJson(response, 500, {
        error: error instanceof Error ? error.message : 'Unable to list voices.',
      })
    }
    return
  }

  if (request.method === 'POST' && url.pathname === '/api/synthesize') {
    try {
      const body = await readJson(request)
      const text =
        typeof body.text === 'string'
          ? body.text.replace(/\r\n/g, '\n').trim()
          : ''
      const voiceName =
        typeof body.voiceName === 'string' && body.voiceName.trim()
          ? body.voiceName.trim()
          : ''

      if (!text) {
        sendJson(response, 422, { error: 'Text is required.' })
        return
      }

      const audioBuffer = await synthesize(text, voiceName)

      response.writeHead(200, {
        ...jsonHeaders,
        'Content-Type': 'audio/wav',
        'Content-Length': audioBuffer.byteLength,
        'Cache-Control': 'no-store',
      })
      response.end(audioBuffer)
    } catch (error) {
      sendJson(response, 500, {
        error:
          error instanceof Error
            ? error.message
            : 'Unable to synthesize audio.',
      })
    }
    return
  }

  sendJson(response, 404, { error: 'Not found.' })
})

server.listen(port, '127.0.0.1', () => {
  console.log(`Open Reader backend listening on http://127.0.0.1:${port}`)
})
