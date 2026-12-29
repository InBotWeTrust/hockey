import {cleanup,render,screen} from '@testing-library/react';
import {afterEach,it,expect} from 'vitest';
import {createMatch,type BarGameSnapshot} from '@hockey/game-core';
import {GameResult} from './GameModals.js';
afterEach(cleanup);
it.each([[40,'+20'],[20,'0'],[0,'−20']] as const)('shows net stars for payout %s below the reply', (payout,expected)=>{
 const view:BarGameSnapshot={id:'paid',kind:'ochko',character:'grigory',player:0,participants:[{userId:'a',displayName:'Игрок',avatarUrl:null},{userId:'grigory',displayName:'Григорий',avatarUrl:null}],runtime:createMatch('ochko',0,0,true,1),ready:null,serverNow:1000,stake:{amount:20,payout}};
 view.runtime.game.winner=payout===40?0:payout===20?'draw':1;
 render(<GameResult view={view} replay={()=>{}} back={()=>{}}/>);
 if(payout===20){expect(screen.queryByLabelText('Изменение баланса звёзд')).not.toBeInTheDocument();return;}
 expect(screen.getByLabelText('Изменение баланса звёзд')).toHaveTextContent(expected);
 expect(screen.getByLabelText('Изменение баланса звёзд')).toHaveAttribute('data-loss',String(payout<20));
});
it('puts the final cumulative score below stars, including player-one orientation',()=>{
 const runtime=createMatch('ochko',0,0,true,1);
 if(runtime.game.kind!=='ochko'||!runtime.game.series)throw Error('Expected series');
 runtime.game.winner=1;runtime.game.series.totals=[21,56];runtime.game.scores=[3,11];
 runtime.game.series.history=([[4,14],[5,16],[6,15],[6,11]] as [number,number][]).map((awards,i)=>({round:i+1,awards,hands:[[],[]],challenged:false}));
 const view:BarGameSnapshot={id:'score',kind:'ochko',character:'grigory',player:1,participants:[{userId:'g',displayName:'Григорий',avatarUrl:null},{userId:'a',displayName:'Игрок',avatarUrl:null}],runtime,ready:null,serverNow:0,stake:{amount:2,payout:4}};
 render(<GameResult view={view} replay={()=>{}} back={()=>{}}/>);
 const stars=screen.getByLabelText('Изменение баланса звёзд'),score=screen.getByLabelText('Итоговый счёт');
 expect(score).toHaveTextContent('Счёт:');
 expect(score).toHaveTextContent('56 : 21');
 expect(score).toHaveTextContent('(14:4, 16:5, 15:6, 11:6)');
 expect(stars.compareDocumentPosition(score)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
it.each([
 {technical:true,totals:[21,0] as [number,number],awards:[18,20] as [number,number],label:'Технический счёт:',penalty:false},
 {technical:false,totals:[15,20] as [number,number],awards:[18,20] as [number,number],label:'Счёт:',penalty:true},
])('distinguishes historical awards from a technical result or challenge penalty: %j',({technical,totals,awards,label,penalty})=>{
 const runtime=createMatch('ochko',0,0,true,1);
 if(runtime.game.kind!=='ochko'||!runtime.game.series)throw Error('Expected series');
 runtime.game.winner=technical?0:1;
 Object.assign(runtime.game.series,{totals,technical,phase:'finished',history:[{round:1,hands:[[],[]],awards,challenged:penalty}]});
 const view:BarGameSnapshot={id:'adjusted',kind:'ochko',character:'grigory',player:0,participants:[{userId:'a',displayName:'Игрок',avatarUrl:null},{userId:'g',displayName:'Григорий',avatarUrl:null}],runtime,ready:null,serverNow:0};
 render(<GameResult view={view} replay={()=>{}} back={()=>{}}/>);
 expect(screen.getByLabelText('Итоговый счёт')).toHaveTextContent(label);
 if(technical)expect(screen.getByLabelText('Итоговый счёт')).toHaveTextContent('раздачи: 18:20');
 if(penalty)expect(screen.getByText('Штраф за проверку счёта: −3')).toBeInTheDocument();
});
it('groups the duel reward with the victory sentence and keeps the star yellow',()=>{
 const runtime=createMatch('darts',0,0,true,1);
 runtime.game.winner=0;
 const view:BarGameSnapshot={id:'duel',kind:'darts',character:null,player:0,participants:[{userId:'a',displayName:'Игрок',avatarUrl:null},{userId:'b',displayName:'Друг',avatarUrl:null}],runtime,ready:null,serverNow:0,duel:{stars:50}};
 render(<GameResult view={view} replay={()=>{}} back={()=>{}}/>);
 const sentence=screen.getByText('Ты выиграл эту партию.');
 expect(sentence).toHaveTextContent('Ты выиграл эту партию. +50 ★');
 expect(screen.getByText('★')).toHaveStyle({color:'#ffcb32'});
});
