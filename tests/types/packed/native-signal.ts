import { speedtest } from 'netblip'
import type { AbortSignalLike, SpeedtestOptions } from 'netblip'

const controller = new AbortController()
const signal: AbortSignalLike = controller.signal
const options: SpeedtestOptions = { signal: controller.signal, stages: ['latency'] }
void speedtest(options)
void speedtest({ signal })
controller.abort('cancel')
const reason: unknown = signal.reason
void reason

// @ts-expect-error incomplete signal is not accepted
void speedtest({ signal: { aborted: false } })
