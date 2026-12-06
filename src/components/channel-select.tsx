export function isMessengerContact(contact: string) {
  return contact.startsWith('messenger:');
}

export function contactLabel(contact: string, name?: string | null) {
  return name || (isMessengerContact(contact) ? 'Messenger contact · ' + contact.slice(-6) : contact);
}

export function ChannelSelect({ value, onChange }: { value?: string; onChange?: (channel: string) => void }) {
  return <select className="channel-select" aria-label="Channel" name="channel" value={value} onChange={event => onChange?.(event.target.value)}>
    <option value="all">All channels</option>
    <option value="whatsapp">WhatsApp</option>
    <option value="messenger">Messenger</option>
  </select>;
}
