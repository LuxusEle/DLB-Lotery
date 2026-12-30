export type Point = [number,number];
export type Outline = [Point,Point,Point,Point];
export type ReviewJob = {task:'audit';count:number;image:string};
export type Reading = {slot:number;letter:string;groups:string[];bonus:string};
export type ReviewResult = {tickets:Reading[]};
export type Options = {
  assetBase?:string; page?:number; rotation?:0|90|180|270; layout?:'auto'|'single'|'grid';
  regions?:Outline[]; profiles?:boolean; ocr?:boolean; sharpen?:boolean; signal?:AbortSignal;
  onProgress?:(event:{percent:number;message:string})=>void;
  review?:(job:ReviewJob,context:{signal?:AbortSignal})=>Promise<ReviewResult>;
};
export interface TicketQR {
  board:'DLB'|'NLB';lottery:string;draw:string;drawDate:string;serial:string;
  letter:string;numbers:string[];extraLabel:string;extra:string;website:string;
}
export interface TicketData {
  sourceKey:string;sourceFile:string;page:number;slot:number;row:number|null;column:number|null;
  rotation:number;barcode:string;qr:TicketQR|null;rawQR:string;sourceQR:string;correctedQR:string;
  qrStatus:string;printedSerialOCR:string;ocrNumbers:string;ocrStatus:string;codexNumbers:string;
  numbers:string;numberStatus:string;conflict:boolean;needsReview:true;
}
export interface Ticket {data:TicketData;image:Blob;crop:Blob}
export interface Batch {
  sourceHash:string;page:number;pageCount:number;layout:'grid'|'single'|'manual'|'profile';
  tickets:Ticket[];warnings:string[];
}
export function scanTickets(file:Blob,options?:Options):Promise<Batch>;
export function markTicket(crop:Blob,labels:{id:string;reference?:string;serial?:string;slot?:number}):Promise<Blob>;
export function parseTicketQR(raw:string):TicketQR|null;
export function compareNumberReads(input:{numberSet?:string;ticket?:TicketQR;codexSet?:string;codexChecked?:boolean;numberReviewed?:boolean}):{value:string;note:string;conflict?:boolean};
