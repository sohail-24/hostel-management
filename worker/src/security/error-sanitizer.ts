const SENSITIVE_PATTERNS: readonly RegExp[] = [
  /postgres(?:ql)?:\/\/[^\s"'`]+/gi,
  /Bearer\s+[A-Za-z0-9._~+/=-]+/gi,
  /rzp_(?:live|test)_[A-Za-z0-9]+/g,
  /re_[A-Za-z0-9_]+/g,
  /(password|secret|token|api[_-]?key)=([^\s&]+)/gi,
];

/**
 * Redacts connection URLs, bearer tokens, and provider secrets before any error
 * message reaches logs or HTTP responses.
 */
export function sanitizeSensitiveText(input: string): string {
  let output = input;
  for (const pattern of SENSITIVE_PATTERNS) {
    output = output.replace(pattern, '[REDACTED]');
  }
  return output;
}

export function toSafeErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return sanitizeSensitiveText(error.message);
  }
  if (typeof error === 'string') {
    return sanitizeSensitiveText(error);
  }
  return 'Unexpected internal error';
}
