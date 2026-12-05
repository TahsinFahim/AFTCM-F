import { maxAttachmentBytes } from './voice-recorder';

const attachmentMimes: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4', mp4: 'video/mp4'
};

export default function AttachmentPicker({ disabled, maxImages, onFiles, onError }: {
  disabled: boolean;
  maxImages: number;
  onFiles: (files: File[]) => void;
  onError: (message: string) => void;
}) {
  return <label className="attachment-picker">
    <input className="sr-only" type="file" multiple disabled={disabled}
      accept={Object.keys(attachmentMimes).map(extension => '.' + extension).join(',')}
      onChange={event => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = '';
        if (!files.length) return;
        const types = files.map(file => attachmentMimes[file.name.split('.').at(-1)?.toLowerCase() ?? '']);
        if (files.length > maxImages || (files.length > 1 && types.some(type => !type?.startsWith('image/')))) {
          onError(`Choose up to ${maxImages} JPG or PNG photos, or one other file.`);
          return;
        }
        if (files.some((file, index) => !types[index] || !file.size || file.size > maxAttachmentBytes)) {
          onError('Choose a JPG, PNG, PDF, MP3, OGG, M4A or MP4 file up to 4 MB.');
          return;
        }
        onFiles(files.map((file, index) => new File([file], file.name, { type: types[index] })));
      }} />
    <span className="sr-only">Attach file</span><span className="composer-paperclip" aria-hidden="true" />
  </label>;
}
