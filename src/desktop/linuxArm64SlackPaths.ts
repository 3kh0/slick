import path from 'node:path';
import { settingsDir } from './paths.js';

export const LINUX_ARM64_SLACK_VERSION = '4.52.155';
export const downloadedSlackResources = () => path.join(settingsDir(), 'linux-arm64-slack', LINUX_ARM64_SLACK_VERSION);
