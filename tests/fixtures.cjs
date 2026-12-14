const T=require('../app/tournament.js');
// Day created before 1.7, with implicit scheme and scoring.
exports.legacyDay=function(now){
 const day=T.newDay(now);
 day.categories=structuredClone(T.divisions.filter(c=>['md','wd'].includes(c.id)));
 day.settings.restMinutes=15;
 return day;
};
