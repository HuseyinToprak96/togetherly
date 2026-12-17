export function MessageReplyQuote({ author, text }: { author: string; text: string }) {
  return (
    <div className="message-reply-quote">
      <strong>{author}</strong>
      <span>{text}</span>
    </div>
  )
}
