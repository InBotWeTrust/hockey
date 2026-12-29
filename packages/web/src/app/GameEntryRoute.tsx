import type {ReactNode} from 'react';
import {Navigate,useLocation} from 'react-router-dom';

export function opensCityMap(search:string){
 const view=new URLSearchParams(search).get('view');
 return view===null||view==='arena'||view==='hub';
}

export function GameEntryRoute({children}:{children:ReactNode}){
 const {search}=useLocation();
 return opensCityMap(search)?<Navigate to="/sections?home=1" replace/>:<>{children}</>;
}
