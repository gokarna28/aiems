import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';

const stringSchema = z.string().min(1).max(100);
const objectSchema = z.object({ a: z.string(), b: z.number().optional() });
const enumSchema = z.enum(['x', 'y', 'z']);
const arraySchema = z.array(z.string());
const nullableSchema = z.string().nullable();
const optionalSchema = z.string().optional();

const stringJson = zodToJsonSchema(stringSchema);
const objectJson = zodToJsonSchema(objectSchema);
const enumJson = zodToJsonSchema(enumSchema);
const arrayJson = zodToJsonSchema(arraySchema);
const nullableJson = zodToJsonSchema(nullableSchema);
const optionalJson = zodToJsonSchema(optionalSchema);

console.log('string', JSON.stringify(stringJson));
console.log('object', JSON.stringify(objectJson));
console.log('enum', JSON.stringify(enumJson));
console.log('array', JSON.stringify(arrayJson));
console.log('nullable', JSON.stringify(nullableJson));
console.log('optional', JSON.stringify(optionalJson));
