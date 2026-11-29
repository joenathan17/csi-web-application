import { z } from 'zod';
import { USERNAME_PATTERN } from '../shared/access.ts';

export const usernameSchema=z.string().trim().min(3).max(32).toLowerCase()
  .regex(new RegExp(`^${USERNAME_PATTERN}$`),'Use 3–32 letters, numbers, dots, underscores, or hyphens; start with a letter or number.');
