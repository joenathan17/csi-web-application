import { loadConfig } from './config.ts';
import { buildApp } from './app.ts';
const config=loadConfig();
const {app}=await buildApp(config);
if(config.emailDriver==='disabled')app.log.warn({event:'email.disabled'},'Email is disabled; invitations are unavailable until delivery is configured');
for(const signal of ['SIGINT','SIGTERM'] as const)process.on(signal,()=>{void app.close();});
try{await app.listen({host:config.host,port:config.port});app.log.info({event:'app.ready'},'CSI application is ready');}
catch(error){app.log.error({err:error,event:'startup.failed'},'Application startup failed');await app.close();process.exitCode=1;}
