import type {CSSProperties} from 'react';
import './welcomeMessages.css';

// Curated showcase examples, not current readings or generated LLM responses.
// Keep the examples short enough to leave the BIM geometry unobstructed.
const conversations = [
 {question:'How is the building doing?',answer:'For example, high washroom humidity would be flagged for investigation against its configured limit.'},
 {question:'Why is the CO₂ rising?',answer:'Check occupancy, ventilation and the recent CO₂ trend before deciding what caused the increase.'},
 {question:'Can you predict the next hour?',answer:'Recent readings and operating context can inform a short-term forecast. The prediction is an estimate.'},
 {question:'Is the air conditioning effective?',answer:'Compare indoor temperature with the AC setting, occupancy and outdoor conditions to investigate performance.'},
 {question:'Where should I investigate first?',answer:'Locate abnormal sensors on the 3D twin, then inspect the alert evidence and historical readings.'},
 {question:'Can I add another sensor?',answer:'Place a new sensor on a BIM wall in Administration. Its telemetry source can be integrated separately.'},
] as const;

const slotSeconds = 8.7;
const cycleSeconds = conversations.length * slotSeconds;
export function WelcomeMessages({playing}:{playing:boolean}) {
 return <aside className={`tl-welcome-messages${playing?'':' tl-messages-paused'}`} aria-label="Illustrative AI conversations, not live building conditions">
  <div className="tl-messages-caption">AI conversation preview <span>·</span> Illustrative</div>
  <div className="tl-messages-track" aria-hidden="true" style={{'--tl-message-cycle':`${cycleSeconds}s`} as CSSProperties}>
   {conversations.map((pair,index)=><div className="tl-message-pair" key={pair.question} style={{'--tl-message-delay':`${(index*slotSeconds-cycleSeconds)%cycleSeconds}s`} as CSSProperties}>
    <div className="tl-message tl-message-question">
     <div className="tl-message-meta"><span className="tl-message-avatar tl-message-user" aria-hidden="true">U</span><span>YOU</span></div>
     <p>{pair.question}</p>
    </div>
    <div className="tl-message tl-message-answer">
     <div className="tl-message-meta"><span className="tl-message-avatar tl-message-ai" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none"><path d="M10 1.5 12.4 7.6 18.5 10 12.4 12.4 10 18.5 7.6 12.4 1.5 10 7.6 7.6Z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><circle cx="10" cy="10" r="1.5" fill="currentColor"/></svg></span><span>TWINLABS AI</span><span className="tl-message-example">EXAMPLE</span></div>
     <p>{pair.answer}</p>
    </div>
   </div>)}
  </div>
  <span className="tl-messages-sr">Example: {conversations[0].question} {conversations[0].answer} These are illustrative responses, not live sensor data.</span>
 </aside>;
}
