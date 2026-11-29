export interface ReleaseNote {
  version:string;
  date:string;
  sections:{label:string;items:string[]}[];
}

// The version-controlled changelog is the release history's only content source.
export function parseReleaseNotes(source:string):ReleaseNote[] {
  const releases:ReleaseNote[]=[];
  let release:ReleaseNote|undefined;
  let section:ReleaseNote['sections'][number]|undefined;
  for(const line of source.split(/\r?\n/)) {
    const heading=/^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})$/.exec(line);
    if(heading){release={version:heading[1]!,date:heading[2]!,sections:[]};releases.push(release);section=undefined;continue;}
    if(!release)continue;
    const category=/^### (.+)$/.exec(line);
    if(category){section={label:category[1]!,items:[]};release.sections.push(section);continue;}
    if(line.startsWith('- ')&&section)section.items.push(line.slice(2));
  }
  return releases;
}
