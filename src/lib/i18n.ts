export type Lang = "en" | "es" | "fr" | "de";
export const LANGS: { id: Lang; label: string }[] = [
  { id: "en", label: "English" },
  { id: "es", label: "Español" },
  { id: "fr", label: "Français" },
  { id: "de", label: "Deutsch" },
];
const D: Record<string, Record<Lang, string>> = {
  search: { en: "Search chats or messages", es: "Buscar chats o mensajes", fr: "Rechercher", de: "Suchen" },
  newChat: { en: "New chat", es: "Nuevo chat", fr: "Nouveau chat", de: "Neuer Chat" },
  joinChat: { en: "Join chat", es: "Unirse", fr: "Rejoindre", de: "Beitreten" },
  typeMessage: { en: "Type a message", es: "Escribe un mensaje", fr: "Écrivez un message", de: "Nachricht schreiben" },
  online: { en: "online", es: "en línea", fr: "en ligne", de: "online" },
  chats: { en: "Chats", es: "Chats", fr: "Discussions", de: "Chats" },
  settings: { en: "Settings", es: "Ajustes", fr: "Paramètres", de: "Einstellungen" },
  archived: { en: "Archived", es: "Archivados", fr: "Archivés", de: "Archiviert" },
};
export function t(lang: Lang, key: keyof typeof D): string {
  return D[key]?.[lang] ?? D[key]?.en ?? key;
}
