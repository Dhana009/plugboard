// The list of adapters: one per app. Adding an app is one file in this folder, its settings, and one line here.
import type { RelayAdapter } from '../../types'
import { telegram } from './telegram'

export const ADAPTERS: readonly RelayAdapter[] = [telegram()]
