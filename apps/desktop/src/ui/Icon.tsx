import type { SVGProps } from "react";

/** Stroke paths on a 24×24 grid. Drawn with `currentColor`, so icons follow the text color. */
const PATHS = {
  receive: ["M12 4v11", "m7 10 5 5 5-5", "M5 20h14"],
  send: ["M21 3 10.5 13.5", "M21 3l-6.5 18-4-7.5L3 9.5z"],
  home: ["M4 11.5 12 5l8 6.5", "M6 10v9.5h12V10", "M10 19.5V14h4v5.5"],
  history: ["M3.5 12a8.5 8.5 0 1 0 2.5-6", "M3.5 4.5V9H8", "M12 8v4.5l3 2"],
  settings: [
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
    "M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  ],
  folder: [
    "M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h4l2 2.5h8a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z",
  ],
  plug: ["M9 3v5", "M15 3v5", "M6.5 8h11v3a5.5 5.5 0 0 1-11 0z", "M12 16.5V21"],
  lock: ["M6 11h12v9.5H6z", "M8.5 11V7.5a3.5 3.5 0 0 1 7 0V11", "M12 15v2"],
  hand: [
    "M8 13V5.5a1.5 1.5 0 0 1 3 0V12",
    "M11 11V4.5a1.5 1.5 0 0 1 3 0V12",
    "M14 11.5V6a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7h-.5a6 6 0 0 1-4.6-2.2L3.6 17a1.6 1.6 0 0 1 2.4-2.1L8 16.5",
  ],
  devices: ["M7 3h10v18H7z", "M11 18h2"],
  monitor: ["M3 4.5h18v11.5H3z", "M8.5 20h7", "M12 16v4"],
  language: [
    "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
    "M3 12h18",
    "M12 3a14 14 0 0 1 0 18",
    "M12 3a14 14 0 0 0 0 18",
  ],
  update: ["M20 12a8 8 0 1 1-2.3-5.7", "M20 4v4.5h-4.5"],
  refresh: ["M20 12a8 8 0 1 1-2.3-5.7", "M20 4v4.5h-4.5"],
  copy: ["M9 9h11v11H9z", "M5 15H4V4h11v1"],
  qr: [
    "M4 4h6v6H4z",
    "M14 4h6v6h-6z",
    "M4 14h6v6H4z",
    "M14 14h2v2h-2z",
    "M18 18h2v2h-2z",
    "M18 14h2",
    "M14 18v2",
  ],
  back: ["M19 12H5", "m11 6-6 6 6 6"],
  power: ["M12 3v8", "M7 6.3a7.5 7.5 0 1 0 10 0"],
  chevronDown: ["m6 9 6 6 6-6"],
  check: ["m5 12.5 4.5 4.5L19 7"],
  file: ["M6 3h8l4 4v14H6z", "M14 3v4h4"],
  image: ["M4 4h16v16H4z", "M8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z", "m20 15-5-5L5 20"],
  video: ["M3 6h13v12H3z", "m16 10 5-3v10l-5-3"],
  audio: [
    "M9 18V5l11-2v13",
    "M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
    "M17 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  ],
  archive: ["M3.5 4h17v4h-17z", "M5 8v12h14V8", "M10 12h4"],
  document: ["M6 3h8l4 4v14H6z", "M14 3v4h4", "M9 12h6", "M9 16h6"],
  code: ["m8 7-5 5 5 5", "m16 7 5 5-5 5"],
  trash: ["M4 7h16", "M9 7V4h6v3", "M6 7l1 13h10l1-13"],
} as const;

export type IconName = keyof typeof PATHS;

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "children"> {
  name: IconName;
  size?: number;
}

/** Decorative by default (`aria-hidden`). Name the control that holds it, not the icon. */
export function Icon({ name, size = 20, className, ...rest }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className ? `icon ${className}` : "icon"}
      {...rest}
    >
      {PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

const EXT_ICON: Record<string, IconName> = {};
const groups: [IconName, string[]][] = [
  ["image", ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "bmp", "svg", "avif", "tiff"]],
  ["video", ["mp4", "mov", "mkv", "avi", "webm", "m4v", "wmv"]],
  ["audio", ["mp3", "wav", "flac", "m4a", "aac", "ogg", "opus"]],
  ["archive", ["zip", "rar", "7z", "tar", "gz", "bz2", "xz", "iso"]],
  [
    "document",
    ["pdf", "doc", "docx", "txt", "md", "rtf", "odt", "xls", "xlsx", "csv", "ppt", "pptx"],
  ],
  [
    "code",
    ["js", "ts", "tsx", "jsx", "json", "html", "css", "py", "rs", "go", "java", "c", "cpp", "sh"],
  ],
];
for (const [icon, exts] of groups) for (const ext of exts) EXT_ICON[ext] = icon;

/** The icon for a file name, from its extension. */
export function fileIcon(name: string): IconName {
  const dot = name.lastIndexOf(".");
  if (dot < 0) return "file";
  return EXT_ICON[name.slice(dot + 1).toLowerCase()] ?? "file";
}
