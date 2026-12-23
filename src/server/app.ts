import Fastify, { type FastifyBaseLogger } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import staticFiles from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import type { AppConfig } from './config.ts';
import { createDatabase,type Database } from './database.ts';
import { createApplicationLogger } from './logging.ts';
import { AppError } from './security.ts';
import { findUnstorableText,UnstorableTextError } from './text.ts';
import { IntegrationError } from './integrations.ts';
import { registerRoutes } from './routes.ts';
import { createWorker } from './jobs.ts';

export async function buildApp(config:AppConfig,options:{database?:Database;worker?:boolean;quiet?:boolean;staticRoot?:string}={}) {
  const logger=createApplicationLogger();
  if(options.quiet)logger.level='silent';
  const database=options.database??createDatabase(config.databaseUrl,error=>logger.error({err:error,event:'database.connection_lost'},'A database connection was lost'));
  const app=Fastify({loggerInstance:logger as FastifyBaseLogger,bodyLimit:128*1024,genReqId:()=>randomUUID(),trustProxy:config.trustProxy??false,requestTimeout:30000});
  await app.register(cookie);
  await app.register(helmet,{contentSecurityPolicy:{directives:{defaultSrc:["'self'"],scriptSrc:["'self'"],styleSrc:["'self'","'unsafe-inline'"],imgSrc:["'self'","data:"],fontSrc:["'self'"],connectSrc:["'self'"],frameAncestors:["'none'"],formAction:["'self'"],upgradeInsecureRequests:config.production?[]:null}},hsts:config.production?{maxAge:31536000}:false});
  await app.register(rateLimit,{max:240,timeWindow:'1 minute'});
  app.addHook('onRequest',async(request,reply)=>{
    reply.header('Referrer-Policy','no-referrer');
    reply.header('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=()');
    if(request.url.startsWith(`${config.basePath}/api/`))reply.header('Cache-Control','no-store');
  });
  // PostgreSQL cannot store NUL characters or unpaired surrogates; reject them before any handler runs.
  app.addHook('preValidation',async request=>{
    const field=findUnstorableText(request.body)??findUnstorableText(request.query);
    if(field!==undefined)throw new UnstorableTextError(field);
  });
  app.setErrorHandler((error,request,reply)=>{
    if(error instanceof ZodError) {
      void reply.status(400).send({code:'VALIDATION_ERROR',message:'Please check the highlighted fields.',fields:Object.fromEntries(error.issues.map(issue=>[issue.path.join('.'),issue.message]))});return;
    }
    if(error instanceof UnstorableTextError){void reply.status(400).send({code:'VALIDATION_ERROR',message:error.message,fields:{[error.field]:error.message}});return;}
    if(error instanceof AppError){void reply.status(error.statusCode).send({code:error.code,message:error.message});return;}
    if(error instanceof IntegrationError){request.log.error({err:error,event:'integration.failed'},'An integration request needs attention');void reply.status(503).send({code:error.code,message:'The service could not complete this action. Please contact support.'});return;}
    const detail=error as {code?:string;statusCode?:number};
    if(detail.code==='23505'){void reply.status(409).send({code:'RECORD_CONFLICT',message:'This record already exists or a related request is already pending.'});return;}
    if(detail.statusCode===429){void reply.status(429).send({code:'RATE_LIMITED',message:'Too many requests. Please wait before trying again.'});return;}
    if(detail.statusCode && detail.statusCode<500){void reply.status(detail.statusCode).send({code:'REQUEST_REJECTED',message:'The request could not be accepted.'});return;}
    request.log.error({err:error,event:'request.failed'},'Request failed');
    void reply.status(500).send({code:'INTERNAL_ERROR',message:'Something went wrong. Please try again or contact support.',requestId:request.id});
  });
  await registerRoutes(app,database,config);
  const staticRoot=options.staticRoot??fileURLToPath(new URL('../../dist/client/',import.meta.url));
  // Source runs from src/server and compiled code from dist/server, both two levels below root.
  if(existsSync(staticRoot))await app.register(staticFiles,{root:staticRoot,prefix:`${config.basePath}/`,index:false,setHeaders:(res,filePath)=>{
    if(filePath.includes(`${path.sep}assets${path.sep}`)||filePath.includes('/assets/'))res.header('Cache-Control','public, max-age=31536000, immutable');
    else res.header('Cache-Control','no-store');
  }});
  if(existsSync(staticRoot))app.get(`${config.basePath}/`,async(_request,reply)=>reply.type('text/html').header('Cache-Control','no-store').sendFile('index.html'));
  app.get('/',async(_request,reply)=>reply.redirect(`${config.basePath}/`));
  app.get(config.basePath,async(_request,reply)=>reply.redirect(`${config.basePath}/`));
  app.setNotFoundHandler((request,reply)=>{
    if(request.method==='GET' && request.url.startsWith(`${config.basePath}/`) && !request.url.startsWith(`${config.basePath}/api/`) && request.headers.accept?.includes('text/html') && existsSync(staticRoot))return reply.type('text/html').header('Cache-Control','no-store').sendFile('index.html');
    return reply.status(404).send({code:'NOT_FOUND',message:'This page was not found.'});
  });
  const worker=createWorker(database,config,logger);
  if(options.worker!==false)await worker.start();
  app.addHook('onClose',async()=>{await worker.stop();if(!options.database)await database.end();});
  return{app,database,worker};
}
