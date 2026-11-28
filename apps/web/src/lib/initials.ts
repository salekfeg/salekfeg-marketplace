// The letters shown in a round placeholder when a chef has no photo: the first letter of the
// first and last words of the name, ignoring anything in brackets. "Chef Test (demo)" gives "CT".
export function initialsOf(name: string): string {
  const words = name
    .replace(/\([^)]*\)/g, " ")
    .split(/\s+/)
    .map((word) => word.replace(/^[^\p{L}]+/u, ""))
    .filter((word) => word.length > 0);

  if (words.length === 0) return "?";

  const first = Array.from(words[0])[0] ?? "";
  const last = words.length > 1 ? (Array.from(words[words.length - 1])[0] ?? "") : "";
  return (first + last).toLocaleUpperCase("en-GB");
}