type LogLevel = 'info' | 'warn' | 'error';

type LogPayload = Record<string, unknown>;

function log(level: LogLevel, payload: LogPayload) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    ...payload,
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export function logInfo(payload: LogPayload) {
  log('info', payload);
}

export function logWarn(payload: LogPayload) {
  log('warn', payload);
}

export function logError(payload: LogPayload) {
  log('error', payload);
}
