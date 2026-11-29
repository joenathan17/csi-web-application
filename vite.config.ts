import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
export default defineConfig({envDir:false,define:{__APP_VERSION__:JSON.stringify(JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8')).version)},plugins:[react()],base:'/CSI/',build:{outDir:'dist/client',emptyOutDir:true},server:{host:'127.0.0.1',port:5173,proxy:{'/CSI/api':{target:'http://127.0.0.1:3000',changeOrigin:false}}}});
