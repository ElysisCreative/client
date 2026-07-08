let pending: ((code: string | null) => void) | null = null;

export function requestInstanceCode(): Promise<string | null> {
  pending?.(null);
  return new Promise((resolve) => {
    pending = resolve;
    window.dispatchEvent(new Event("request-instance-code"));
  });
}

export function resolveInstanceCode(code: string | null) {
  pending?.(code);
  pending = null;
}
