const DEFAULT_LANGUAGE_COLOR = "#7CC4FF";
export const OTHER_LANGUAGE_COLOR = "#4C5E7E";

const LANGUAGE_COLOR_MAP: Readonly<Record<string, string>> = {
  all: "#FFB547",
  python: "#4B9CE2",
  typescript: "#3B8CEB",
  javascript: "#F2DF5E",
  go: "#29C5E6",
  rust: "#E3A378",
  java: "#E68D47",
  "c++": "#F35A87",
  cpp: "#F35A87",
  c: "#8EA4C8",
  "c#": "#36B86C",
  csharp: "#36B86C",
  swift: "#FA7343",
  kotlin: "#A97BFF",
  vue: "#41C489",
  shell: "#8EE05A",
  dart: "#2EC4D6",
  php: "#8F9DE8",
  ruby: "#E05A5A",
  jupyter: "#F38B3C",
  "jupyter notebook": "#F38B3C",
  "jupyter-notebook": "#F38B3C",
  html: "#E96C4C",
  css: "#7C6EF6",
  zig: "#F2B649",
  elixir: "#9F74D8",
};

export function getLanguageColor(
  language: string | null | undefined,
): string {
  if (!language) {
    return DEFAULT_LANGUAGE_COLOR;
  }
  const normalized = language.trim().toLowerCase();
  return LANGUAGE_COLOR_MAP[normalized] ?? DEFAULT_LANGUAGE_COLOR;
}
