import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const schools = defineCollection({
  loader: glob({ base: './src/content/schools', pattern: '**/*.md' }),
  schema: z.object({
    title: z.string(),
    short: z.string().optional(),
    kind: z.enum(['институт', 'университет', 'кафедра', 'лаборатория', 'нии', 'центр']).default('институт'),
    city: z.string(),
    founded: z.number(),
    closed: z.number().nullable().optional(),
    status: z.enum(['active', 'closed', 'merged']).default('active'),
    mergedInto: z.string().nullable().optional(),
    size: z.number().min(1).max(5).default(3),
    parents: z.array(z.string()).default([]),
    photo: z.string().nullable().optional(),
    foundedBy: z.string().nullable().optional(),
  }),
});

const people = defineCollection({
  loader: glob({ base: './src/content/people', pattern: '**/*.md' }),
  schema: z.object({
    name: z.string(),
    birth: z.number(),
    death: z.number().nullable().optional(),
    city: z.string(),
    size: z.number().min(1).max(5).default(3),
    schools: z.array(z.string()).default([]),
    teacher: z.string().nullable().optional(),
    rank: z.string().optional(),
    awards: z.array(z.string()).default([]),
    photo: z.string().nullable().optional(),
  }),
});

export const collections = { schools, people };
