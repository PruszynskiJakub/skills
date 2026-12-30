#!/usr/bin/env node
// node palette.mjs --into page.html
// Only the colours: the palette from sketch.css as CSS variables, light and dark, no fonts or shapes.
// Replaces the <!-- palette --> marker in a page's <head> with one <style> block.
import{readFileSync as R,writeFileSync as W}from'node:fs';import{dirname,join}from'node:path';import{fileURLToPath}from'node:url';
const here=dirname(fileURLToPath(import.meta.url)),args=process.argv.slice(2),i=args.indexOf('--into'),into=i<0?null:args[i+1];
if(!into){console.error('usage: node palette.mjs --into page.html');process.exit(2)}
const css=R(join(here,'sketch.css'),'utf8'),[light,dark]=css.split('@media(prefers-color-scheme:dark)');
const colours=s=>[...s.matchAll(/--([a-z-]+):(#[0-9a-f]{3,8})/gi)].map(m=>`--${m[1]}:${m[2]}`).join(';');
const block=`<style>:root{color-scheme:light dark;${colours(light)}}@media(prefers-color-scheme:dark){:root{${colours(dark)}}}</style>`;
const page=R(into,'utf8');if(!page.includes('<!-- palette -->')){console.error(`${into} has no <!-- palette --> marker in its <head>`);process.exit(1)}
W(into,page.replace('<!-- palette -->',()=>block));console.log(`${into}: palette added`);
