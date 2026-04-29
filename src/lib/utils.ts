// Tailwind class concat helper (shadcn convention). clsx handles
// conditional classes; twMerge resolves conflicts (e.g. "p-2 p-4" → "p-4")
// so component variant + caller override compose cleanly.
import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
