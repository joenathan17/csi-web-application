import pg from 'pg';
import { loadConfig } from '../src/server/config.ts';
import { createDistributorServices } from '../src/server/distributors.ts';
const config=loadConfig();
if(config.production||config.emailDriver!=='local'||config.storageDriver!=='local')throw new Error('Demo data is only allowed with local development adapters');
const database=new pg.Pool({connectionString:config.databaseUrl});
try{
  const actor=(await database.query("SELECT * FROM staff_users WHERE role='admin' AND active ORDER BY created_at LIMIT 1")).rows[0];
  if(!actor)throw new Error('Create the first administrator before adding demo data');
  const samples=[['Aurora Trading Pte. Ltd.','Singapore','Amelia Tan','amelia@aurora.example','DEMO-001',true],['Harbor Foods Australia','Australia','Oliver Chen','oliver@harbor.example','DEMO-002',true],['Northstar Distribution','United Arab Emirates','Sara Hassan','sara@northstar.example','DEMO-003',false],['Pacific Market Supply','Philippines','Isabella Cruz','isabella@pacific.example','DEMO-004',true]];
  for(const[name,country,picName,picEmail,externalCode,picVerified]of samples){
    if((await database.query('SELECT 1 FROM distributors WHERE external_code=$1',[externalCode])).rowCount)continue;
    await createDistributorServices(database,config).save({name,country,picName,picEmail,externalCode,picVerified,address:'Sample address — replace before use',picPhone:'',status:'active'},{id:actor.id,username:actor.username,email:actor.email,displayName:actor.display_name,role:actor.role});
  }
  console.log('Four clearly marked DEMO distributors are available. No emails were sent.');
}finally{await database.end();}
