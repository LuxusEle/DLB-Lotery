import type {ReviewJob,ReviewResult} from '../index.js';
export function signedIn():Promise<boolean>;
export function reviewSheet(job:ReviewJob):Promise<ReviewResult>;
export function validateAnswer(task:'audit',count:number,value:unknown):ReviewResult;
