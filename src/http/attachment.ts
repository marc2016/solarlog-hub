/** RFC 8187 does not allow these, but encodeURIComponent keeps them. */
const percent = (c: string) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`;

/** `Content-Disposition` that saves the answer under this name. */
export const attachment = (fileName: string) =>
  `attachment; filename*=UTF-8''${encodeURIComponent(fileName).replace(/['()*]/g, percent)}`;
