import type {WeeklyChallenge} from '../api/weeklyChallenge.js';
import {Target} from 'lucide-react';
import {MapActionButton} from './MapActionButton.js';
import './map-actions.css';
export function MapWeeklyChallenge({challenge,onOpen}:{challenge:WeeklyChallenge|null|undefined;onOpen:()=>void}){
 if(challenge?.status!=='running'||challenge.rewardClaimedAt)return null;
 const completed=challenge.tasks.filter(task=>task.completed).length;
 return <div className="map-weekly-action"><MapActionButton label="Челлендж" progress={`${completed}/${challenge.tasks.length}`} icon={<Target/>} onClick={onOpen}/></div>;
}
