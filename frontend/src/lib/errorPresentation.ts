const technicalError = /(?:\b(?:HubException|[A-Za-z]+Exception|TypeError|ReferenceError|SyntaxError)\b|an unexpected error occurred|failed to (?:invoke|fetch)|stack trace|\n\s*at\s|https?:\/\/|(?:\.cs|\.tsx?|\.jsx?):\d+)/i

export function displayErrorMessage(message: string): string {
  return technicalError.test(message) ? 'Bir hata oluştu.' : message
}
