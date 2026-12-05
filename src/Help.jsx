import React, {useRef} from 'react';
import {CircleHelp, Palette} from 'lucide-react';
import {CircleGlyph} from './SystemGlyphs';
import TrophyIcon from './TrophyIcon';

// Each control as [action, keys, alternative]: the keys show as keycaps, the alternative as plain text after "or".
const CONTROLS=[
 ['Move',['↑','↓','←','→'],'WASD'],
 ['Open',['Enter'],'✕ on the PSP'],
 ['Back',['Esc'],'○ on the PSP'],
];

// The ? at the top of the controls in the bottom-right corner. It opens a short help card in the same system dialog
// as Leave a memo, tinted with the theme's [top, bottom] colours.
export default function Help({colors}){
 const dialog=useRef(null);
 return <>
  <button className="page-control help-toggle" onClick={()=>dialog.current.showModal()} aria-label="Help" title="Help"><CircleHelp size={18} strokeWidth={1.5}/></button>
  <dialog ref={dialog} className="system-dialog help-dialog" aria-labelledby="help-title" onWheel={event=>event.stopPropagation()}
   style={{'--dialog-a':colors[0],'--dialog-b':colors[1]}}>
   <div className="system-panel">
    <p className="system-eyebrow"><CircleHelp size={13} strokeWidth={1.8} aria-hidden="true"/>Help</p>
    <h2 id="help-title">How to explore</h2>
    <p className="system-description">Drive the PSP with your keyboard, or click its buttons and screen.</p>
    <dl className="help-keys">
     {CONTROLS.map(([action,keys,alt])=><React.Fragment key={action}>
      <dt>{action}</dt>
      <dd>{keys.map(key=><kbd key={key}>{key}</kbd>)}<span className="or">or</span>{alt}</dd>
     </React.Fragment>)}
    </dl>
    <ul className="help-tips">
     <li><TrophyIcon grade="platinum" className="help-icon"/>Collect trophies as you explore. Find all 7 for the Platinum.</li>
     <li><Palette className="help-icon" strokeWidth={1.5} aria-hidden="true"/>Switch themes in Settings to change the whole experience.</li>
    </ul>
    <div className="system-actions"><button type="button" onClick={()=>dialog.current.close()} autoFocus><CircleGlyph/>Back</button></div>
   </div>
  </dialog>
 </>;
}
