export function contactChannel(contact: string) {
  if (contact.startsWith('instagram:')) return 'Instagram';
  if (contact.startsWith('messenger:')) return 'Messenger';
  return 'WhatsApp';
}

export function contactLabel(contact: string, name?: string | null) {
  const channel = contactChannel(contact);
  return name || (channel === 'WhatsApp' ? contact : `${channel} contact · ${contact.slice(-6)}`);
}

export function ChannelSelect({ value, onChange }: { value?: string; onChange?: (channel: string) => void }) {
  return <select className="channel-select" aria-label="Channel" name="channel" value={value} onChange={event => onChange?.(event.target.value)}>
    <option value="all">All channels</option>
    <option value="whatsapp">WhatsApp</option>
    <option value="messenger">Messenger</option>
    <option value="instagram">Instagram</option>
  </select>;
}
