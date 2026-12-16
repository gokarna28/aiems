import { z } from 'zod';

const stringSchema = z.string().min(1).max(100);
console.log('string def keys', Object.keys(stringSchema._def));
console.log('string checks', JSON.stringify(stringSchema._def.checks));

const objectSchema = z.object({ a: z.string(), b: z.number().optional() });
console.log('object def typeName', objectSchema._def.typeName);
const shape = objectSchema._def.shape();
console.log('object shape entries', Object.entries(shape).map(([k, v]) => [k, Object.keys(v._def), v._def.required]));

const enumSchema = z.enum(['x', 'y']);
console.log('enum def keys', Object.keys(enumSchema._def));
console.log('enum values', enumSchema._def.values);

const arraySchema = z.array(z.string());
console.log('array def keys', Object.keys(arraySchema._def));
console.log('array element def keys', Object.keys(arraySchema._def.element._def));

const optionalSchema = z.string().optional();
console.log('optional def typeName', optionalSchema._def.typeName);
console.log('optional innerType def typeName', optionalSchema._def.innerType._def.typeName);

const nullableSchema = z.string().nullable();
console.log('nullable def typeName', nullableSchema._def.typeName);
console.log('nullable innerType def typeName', nullableSchema._def.innerType._def.typeName);
