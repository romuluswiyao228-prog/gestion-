/**
 * crypto.randomUUID n'existe que dans les contextes sécurisés
 * (https ou localhost). Sur http://<ip-locale> (téléphone sur le même
 * réseau que `npm run dev -- --host`), il est absent et tout appel
 * (création de vente, bande, client…) levait une erreur. Repli v4 basé
 * sur getRandomValues, disponible aussi en http.
 */
if (typeof crypto !== 'undefined') {
  const c = crypto as unknown as { randomUUID?: () => string }
  if (typeof c.randomUUID !== 'function') {
    c.randomUUID = function randomUUID(): string {
      if (typeof crypto.getRandomValues === 'function') {
        const bytes = new Uint8Array(16)
        crypto.getRandomValues(bytes)
        bytes[6] = (bytes[6] & 0x0f) | 0x40
        bytes[8] = (bytes[8] & 0x3f) | 0x80
        const h = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
        return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
      }
      // Dernier recours (vieux navigateurs) : uuid v4 « suffisant » pour des ids locaux.
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
        const r = (Math.random() * 16) | 0
        return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16)
      })
    }
  }
}
