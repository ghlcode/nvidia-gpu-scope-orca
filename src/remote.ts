import { spawn } from 'node:child_process'
import { ALL_FIELDS, BASIC_FIELDS, buildChildEnv, gpuInfoFromRow, parseCsvRow } from './nvidia'
import type { GpuInfo, SystemStats } from './types'

export interface SshConnection {
  alias: string
  user?: string
  port?: number
}

export interface RemoteTarget extends SshConnection {
  path?: string
}

export interface RemoteSample {
  gpus: GpuInfo[]
  system?: SystemStats
  gpuError?: string
}

export interface RemoteSamplerLike {
  sample(): Promise<RemoteSample>
  stop(): void
}

export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`
}

/**
 * POSIX sh loop run on the remote SSH host. It reads one request per line and
 * answers with prefixed lines:
 *   R:<full query row>  or  B:<basic fallback row>
 *   S:<cpu> <cores> <memUsed> <memTotal> <memPercent>
 *   ERR:<nvidia-smi output>  when GPU readings are unavailable
 *   END
 */
export function buildRemoteScript(path: string | undefined, smiCommand: string): string {
  const fullFields = ALL_FIELDS.join(',')
  const basicFields = BASIC_FIELDS.join(',')
  return [
    'export LC_ALL=C',
    ...(path ? [`test -d ${shellQuote(path)} || exit 23`] : []),
    `SMI=${shellQuote(smiCommand)}`,
    'collect_gpus() {',
    '  if ! command -v "$SMI" >/dev/null 2>&1 && [ ! -x "$SMI" ]; then',
    "    printf 'ERR:nvidia-smi was not found on the remote host.\\n'",
    '    return',
    '  fi',
    '  out=',
    // Remember a working fallback for the lifetime of this SSH session.
    "  if [ \"$basic_only\" != 1 ]; then",
    `    out=$("$SMI" "--query-gpu=${fullFields}" "--format=csv,noheader,nounits" 2>&1)`,
    "    if [ \"$?\" -eq 0 ] && [ -n \"$out\" ]; then",
    "      printf '%s\\n' \"$out\" | sed 's/^/R:/'",
    "      return",
    "    fi",
    "  fi",
    `  basic=$("$SMI" "--query-gpu=${basicFields}" "--format=csv,noheader,nounits" 2>&1)`,
    "  if [ \"$?\" -eq 0 ] && [ -n \"$basic\" ]; then",
    "    basic_only=1",
    "    printf '%s\\n' \"$basic\" | sed 's/^/B:/'",
    "  else",
    "    basic_only=0",
    "    printf '%s\\n' \"${basic:-${out:-no GPUs reported}}\" | sed 's/^/ERR:/'",
    "  fi",
    "}",
    "basic_only=0",
    "prev_idle=",
    "prev_total=",
    "while IFS= read -r _request; do",
    "  collect_gpus",
    "  if [ -r /proc/stat ] && [ -r /proc/meminfo ]; then",
    // One awk pass reads CPU and memory. Exclude guest ticks already in user/nice.
    "    stats=$(awk -v pi=\"$prev_idle\" -v pt=\"$prev_total\" '",
    "      /^cpu / { idle=$5+$6; for (i=2; i<=9; i++) total+=$i }",
    "      /^cpu[0-9]+ / { cores++ }",
    "      /^MemTotal:/ { memory=$2 }",
    "      /^MemAvailable:/ { available=$2; found=1 }",
    "      END {",
    "        cpu=(pt!=\"\" && total>pt) ? 100*(1-(idle-pi)/(total-pt)) : 0",
    "        if (cpu<0) cpu=0",
    "        if (cpu>100) cpu=100",
    "        if (!found) memory=0",
    "        used=(memory>available) ? memory-available : 0",
    "        printf \"%.0f %.0f %.1f %d %.0f %.0f %.1f\", idle,total,cpu,cores,used*1024,memory*1024,(memory>0 ? used*100/memory : 0)",
    "      }",
    "    ' /proc/stat /proc/meminfo 2>/dev/null)",
    "    set -- $stats",
    "    prev_idle=$1",
    "    prev_total=$2",
    "    printf 'S:%s %s %s %s %s\\n' \"$3\" \"$4\" \"$5\" \"$6\" \"$7\"",
    "  fi",
    "  printf 'END\\n'",
    'done'
  ].join('\n')
}

export function buildSshArgs(connection: SshConnection, script: string): string[] {
  return [
    '-T',
    '-oBatchMode=yes',
    '-oClearAllForwardings=yes',
    '-oStrictHostKeyChecking=yes',
    '-oConnectTimeout=6',
    '-oServerAliveInterval=5',
    '-oServerAliveCountMax=2',
    '-oRemoteCommand=none',
    ...(connection.user ? ['-l', connection.user] : []),
    ...(connection.port ? ['-p', String(connection.port)] : []),
    '--',
    connection.alias,
    `sh -c ${shellQuote(script)}`
  ]
}

function remoteErrorText(errors: readonly string[]): string {
  const lines = [...new Set(errors.map((line) => line.trim()).filter(Boolean))]
  const detail = lines.join(' ').slice(0, 500)
  const lower = detail.toLowerCase()
  let hint: string | undefined

  if (lower.includes('nvidia-smi was not found')) {
    hint = 'Check the NVIDIA driver installation or the remoteNvidiaSmiPath setting.'
  } else if (
    lower.includes('failed to initialize nvml') ||
    lower.includes("couldn't find") ||
    lower.includes('failed to initialize') ||
    lower.includes("couldn't communicate") ||
    lower.includes('driver')
  ) {
    hint =
      'The NVIDIA driver on the remote host did not respond. Check that the driver is loaded and matches the GPU.'
  } else if (lower.includes('no devices were found')) {
    hint = 'nvidia-smi cannot see a GPU on the remote host.'
  } else if (lower.includes('insufficient permissions') || lower.includes('permission denied')) {
    hint = 'The remote user cannot access the GPU.'
  } else if (lower.includes('not a valid field')) {
    hint = 'The remote driver does not support every queried metric. Basic metrics were retried.'
  }

  return [
    `Remote nvidia-smi query failed: ${detail || 'unknown error'}`,
    hint
  ]
    .filter(Boolean)
    .join('\n')
}

function parseCount(value: string | undefined): number {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : 0
}

export function parseRemoteLines(lines: readonly string[]): RemoteSample {
  const gpus: GpuInfo[] = []
  const errors: string[] = []
  let system: SystemStats | undefined

  for (const raw of lines) {
    const line = raw.replace(/\r$/, '')
    if (line.startsWith('S:')) {
      const parts = line.slice(2).trim().split(/\s+/)
      const memoryTotalBytes = parseCount(parts[3])
      if (memoryTotalBytes > 0) {
        system = {
          cpuUsagePercent: Number(parts[0]) || 0,
          cpuCoreCount: parseCount(parts[1]),
          memoryUsedBytes: Number(parts[2]) || 0,
          memoryTotalBytes,
          memoryUsagePercent: Number(parts[4]) || 0
        }
      }
    } else if (line.startsWith('R:') || line.startsWith('B:')) {
      const fields = line.startsWith('R:') ? ALL_FIELDS : BASIC_FIELDS
      const output = line.slice(2).trim()
      const row = parseCsvRow(output)
      if (row.length === fields.length && /^\d+$/.test(row[0])) {
        gpus.push(gpuInfoFromRow(fields, row))
      } else if (output) {
        errors.push(output)
      }
    } else if (line.startsWith('ERR:')) {
      const message = line.slice(4).trim()
      if (message) errors.push(message)
    }
  }

  const sample: RemoteSample = { gpus }
  if (system) sample.system = system
  if (errors.length > 0) sample.gpuError = remoteErrorText(errors)
  else if (gpus.length === 0) sample.gpuError = 'nvidia-smi reported no GPUs on the remote host.'
  return sample
}

/**
 * Keeps one non-interactive SSH session open and requests one sample at a time.
 * Persistent shell variables on the remote side make CPU usage a delta between
 * samples, like the local SystemMonitor.
 */
export class RemoteSampler implements RemoteSamplerLike {
  private readonly child
  private readonly alias: string
  private readonly path?: string
  private readonly timeoutMs: number
  private buffer = ''
  private received = 0
  private lines: string[] = []
  private stderr = ''
  private pending = false
  private pendingPromise?: Promise<RemoteSample>
  private resolvePending?: (sample: RemoteSample) => void
  private rejectPending?: (error: Error) => void
  private timer?: ReturnType<typeof setTimeout>
  private failure?: Error
  private stopped = false

  constructor(target: RemoteTarget, smiCommand: string, timeoutMs: number) {
    this.alias = target.alias
    this.path = target.path
    this.timeoutMs = timeoutMs
    const script = buildRemoteScript(target.path, smiCommand)
    this.child = spawn('ssh', buildSshArgs(target, script), {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: buildChildEnv()
    })

    this.child.stdout?.setEncoding('utf8')
    this.child.stderr?.setEncoding('utf8')
    this.child.stdout?.on('data', (chunk: string) => this.onStdout(chunk))
    this.child.stderr?.on('data', (chunk: string) => {
      this.stderr = (this.stderr + chunk).slice(-4000)
    })
    this.child.stdin?.on('error', () => this.fail(new Error(this.exitMessage(1))))
    this.child.once('error', (error: { code?: string; message?: string }) => {
      if (this.stopped) return
      const message =
        error.code === 'ENOENT'
          ? 'The OpenSSH ssh executable was not found on the Orca host.'
          : `Could not start ssh: ${error.message ?? String(error)}`
      this.fail(new Error(message))
    })
    this.child.once('close', (code: number | null) => {
      if (this.stopped) return
      this.fail(new Error(this.exitMessage(code ?? 0)))
    })
  }

  sample(): Promise<RemoteSample> {
    if (this.failure) {
      return Promise.reject(this.failure)
    }
    if (this.stopped) {
      return Promise.reject(new Error('Remote GPU session is closed.'))
    }
    if (this.pending && this.pendingPromise) {
      return this.pendingPromise
    }

    this.pending = true
    this.lines = []
    this.received = 0
    this.pendingPromise = new Promise<RemoteSample>((resolve, reject) => {
      this.resolvePending = resolve
      this.rejectPending = reject
    })
    this.timer = setTimeout(() => {
      this.fail(new Error(`Remote GPU query timed out after ${this.timeoutMs} ms.`))
    }, this.timeoutMs)

    try {
      this.child.stdin?.write('sample\n')
    } catch {
      this.fail(new Error(this.exitMessage(1)))
    }
    return this.pendingPromise
  }

  stop(): void {
    if (this.stopped) return
    this.fail(new Error('Remote GPU session stopped.'))
  }

  private onStdout(chunk: string): void {
    if (this.stopped) return
    this.received += chunk.length
    if (this.received > 1024 * 1024) {
      this.fail(new Error('SSH sample exceeded the output limit.'))
      return
    }
    this.buffer += chunk
    let newline = this.buffer.indexOf('\n')
    while (newline >= 0) {
      let line = this.buffer.slice(0, newline)
      if (line.endsWith('\r')) line = line.slice(0, -1)
      this.buffer = this.buffer.slice(newline + 1)
      if (line === 'END') {
        this.finishSample()
      } else if (this.pending) {
        this.lines.push(line)
      }
      newline = this.buffer.indexOf('\n')
    }
  }

  private finishSample(): void {
    if (!this.pending) return
    if (this.timer !== undefined) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
    const sample = parseRemoteLines(this.lines)
    this.pending = false
    this.resolvePending?.(sample)
  }

  private fail(error: Error): void {
    if (this.failure) return
    this.failure = error
    if (this.timer !== undefined) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
    if (this.pending) {
      this.pending = false
      this.rejectPending?.(error)
    }
    this.stopChildQuietly()
  }

  private stopChildQuietly(): void {
    this.stopped = true
    try {
      this.child.stdin?.destroy()
    } catch {
      // ignore
    }
    if (!this.child.killed) {
      try {
        this.child.kill()
      } catch {
        // ignore
      }
    }
  }

  private exitMessage(code: number): string {
    if (code === 23) {
      return `Workspace directory does not exist on remote host ${this.alias}: ${this.path}`
    }
    const stderrLine = this.stderr
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(-1)[0]
    const detail = stderrLine ? ` (${stderrLine.slice(0, 240)})` : ''
    if (code === 255) {
      return `SSH connection to ${this.alias} failed. Check the SSH alias, host key, and non-interactive login.${detail}`
    }
    return `Remote GPU session on ${this.alias} exited with code ${code}.${detail}`
  }
}
