import type { SpeedtestResult } from 'netblip'
// @ts-expect-error declaration-only types must use type-only imports
import { HistoryEntry } from 'netblip'
// @ts-expect-error package exports must block deep JS imports
import { speedtest as deepSpeedtest } from 'netblip/src/index.js'
// @ts-expect-error package exports must block deep declaration imports
import type { SpeedtestOptions } from 'netblip/src/measurement-types.js'
// @ts-expect-error internal history helpers are not runtime exports
import { saveResult } from 'netblip'
// @ts-expect-error package metadata is not an exported subpath
import metadata from 'netblip/package.json'
declare const result: SpeedtestResult
// @ts-expect-error quality is optional even in a packed consumer
const requiredQuality: NonNullable<SpeedtestResult['quality']> = result.quality
void requiredQuality
