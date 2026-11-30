import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Joins classes; a caller's className wins over the component's own. */
export const cn = (...inputs: ClassValue[]): string => twMerge(clsx(inputs));
