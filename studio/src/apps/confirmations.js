import { locale, translate } from '../i18n.js'

// Keep names and paths on one line, separate from the host's warnings.
const line = (value) => value.replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu, '�')

export function previewConfirmation(bucketName, language = locale()) {
  return [
    translate('Allow this local build to edit this Bucket?', language),
    line(bucketName),
    translate('Changes sync to other devices. Closing the preview does not undo them.', language)
  ].join('\n')
}

export function migrationConfirmation({ manifest, root, files, deletions, changes }, language = locale()) {
  const t = (key) => translate(key, language)
  const count = new Intl.NumberFormat(language).format
  // app.json is part of the upload, but is not a user record.
  const bytes = files.reduce((sum, item) => sum + item.file.size, 0)
  return [
    t('Apply this version and upgrade your data?'),
    line(manifest.name) + ' ' + line(manifest.version),
    t('Previous Bucket Root') + ' ' + root,
    t('Records written') + ' ' + count(files.length - 1),
    t('Records deleted') + ' ' + count(deletions.length),
    t('Upload bytes including the binding') + ' ' + count(bytes),
    t('Older releases may no longer open this data. Cancel to keep the current version.'),
    ...changes.slice(0, 8).map((item) => t(item.delete ? 'Delete' : 'Write') + ' ' + line(item.path)),
    ...(changes.length > 8 ? ['…'] : [])
  ].join('\n')
}
