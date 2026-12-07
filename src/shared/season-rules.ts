import { z } from 'zod'
import { activitySchema, type Activity } from './domain'
import type { EvaluationContext } from './evidence'
import { currencyCostSchema } from './gear-variants'
import { socketRulesSchema } from './sockets'
import { embellishmentRulesSchema } from './item-enhancements'

export const rulesSourceSchema=z.object({title:z.string().min(1),url:z.string().url(),checkedAt:z.string().datetime()})
const gameBuildSchema=z.string().regex(/^\d+(?:\.\d+)*$/)
export const seasonRulesetSchema=z.object({
  schemaVersion:z.literal(1).default(1),id:z.string().min(1),name:z.string().min(1),seasonId:z.string().min(1),builds:z.object({min:gameBuildSchema,max:gameBuildSchema,additional:gameBuildSchema.array().optional()}),regions:z.array(z.string()).default([]),
  effectiveFrom:z.string().datetime(),effectiveUntil:z.string().datetime().nullable().default(null),status:z.enum(['active','announced','retired']),validated:z.boolean().default(false),sources:z.array(rulesSourceSchema).default([]),validationFixtures:z.array(z.string()).default([]),
  candidateCoverage:z.enum(['complete','partial','unknown']).default('unknown'),constraintsCoverage:z.enum(['complete','partial','unknown']).default('unknown'),
  upgradeTracks:z.array(z.object({id:z.string().min(1),name:z.string(),ranks:z.array(z.object({rank:z.number().int().positive(),itemLevel:z.number().nonnegative(),cost:z.array(currencyCostSchema).nullable(),discountRequired:z.boolean().optional()})).min(1),
    // Ranks past the crest ladder carry no crest cost; `via` names how players reach one, and a rank without it is never offered
    beyondRanks:z.array(z.object({rank:z.number().int().positive(),itemLevel:z.number().nonnegative(),via:z.enum(['venomstone','elevated']).nullable().optional()})).optional()})).default([]),
  // Which items each route past the crest ladder applies to, reviewed against the content notes and observed top-player gear
  ascension:z.object({venomstoneInventoryTypes:z.array(z.number().int().nonnegative()),elevatedEncounters:z.array(z.string().min(1)),elevatedSets:z.boolean()}).optional(),
  sockets:socketRulesSchema.optional(),
  embellishments:embellishmentRulesSchema.optional(),
  // Epic crafted gear: the reagent sets the band and crafting quality 1 to 5 the level inside it. Not in the game files, so each comes with its sources
  crafting:z.object({minQuality:z.number().int().min(1).max(5),tracks:z.array(z.object({name:z.string().min(1),reagent:z.string().min(1),levels:z.array(z.number().nonnegative()).length(5)})).min(1),sources:z.array(rulesSourceSchema).min(1)}).optional(),
  restrictions:z.array(z.object({group:z.string().min(1),maxEquipped:z.number().int().nonnegative()})).default([]),minimumGroups:z.array(z.object({group:z.string().min(1),minEquipped:z.number().int().nonnegative()})).default([]),
  rewardTables:z.array(z.object({activity:z.enum([...activitySchema.options,'crafting','world']),difficulty:z.string(),itemLevel:z.number().nonnegative(),sourceUrl:z.string().url()})).default([]),
}).superRefine((rules,ctx)=>{
  if(compareBuilds(rules.builds.min,rules.builds.max)>0)ctx.addIssue({code:'custom',message:'Build range is reversed',path:['builds']})
  if(rules.effectiveUntil&&Date.parse(rules.effectiveUntil)<=Date.parse(rules.effectiveFrom))ctx.addIssue({code:'custom',message:'Rules interval is empty',path:['effectiveUntil']})
  if(new Set(rules.upgradeTracks.map(track=>track.id)).size!==rules.upgradeTracks.length)ctx.addIssue({code:'custom',message:'Duplicate upgrade track'})
  for(const [i,track]of rules.upgradeTracks.entries()){
    if(new Set(track.ranks.map(rank=>rank.rank)).size!==track.ranks.length)ctx.addIssue({code:'custom',message:'Duplicate upgrade rank',path:['upgradeTracks',i]})
    const sorted=[...track.ranks].sort((a,b)=>a.rank-b.rank)
    if(sorted.some((rank,index)=>index>0&&rank.itemLevel<sorted[index-1]!.itemLevel))ctx.addIssue({code:'custom',message:'Upgrade levels must not decrease',path:['upgradeTracks',i]})
  }
})
export type SeasonRuleset=z.infer<typeof seasonRulesetSchema>
export const seasonRulesCatalogSchema=z.object({schemaVersion:z.literal(1),rulesets:z.array(seasonRulesetSchema)})
export type SeasonRulesCatalog=z.infer<typeof seasonRulesCatalogSchema>
export const contentPreferencesSchema=z.object({activities:z.array(activitySchema).default(['mythicPlus','raiding','pvp']),difficulties:z.array(z.string()).default([]),allowCrafting:z.boolean().default(true),excludedMethods:z.array(z.string()).default([])})
export type ContentPreferences=z.infer<typeof contentPreferencesSchema>
export function defaultContentPreferences(activity?:Activity):ContentPreferences{return contentPreferencesSchema.parse(activity?{activities:[activity]}:{})}
export function compareBuilds(a:string,b:string):number {
  const left=a.split('.').map(Number),right=b.split('.').map(Number)
  for(let i=0;i<Math.max(left.length,right.length);i++){const difference=(left[i]??0)-(right[i]??0);if(difference)return Math.sign(difference)}return 0
}
export function rulesetRejectionReasons(rules:SeasonRuleset,context:EvaluationContext):string[]{
  const reasons:string[]=[]
  const now=Date.parse(context.now)
  if(!rules.validated||!rules.sources.length||!rules.validationFixtures.length)reasons.push('This ruleset has not passed source and fixture validation')
  if(rules.sources.some(source=>Date.parse(source.checkedAt)>now+5*60_000))reasons.push('Ruleset source verification is dated in the future')
  if(rules.status!=='active')reasons.push(rules.status==='announced'?'These rules are announced, not available now':'These rules are retired')
  if(!Number.isFinite(now)||now<Date.parse(rules.effectiveFrom)||(rules.effectiveUntil&&now>=Date.parse(rules.effectiveUntil)))reasons.push('These rules are outside their effective interval')
  const build=context.gameBuild
  if(!build||(!rules.builds.additional?.includes(build)&&(compareBuilds(build,rules.builds.min)<0||compareBuilds(build,rules.builds.max)>0)))reasons.push('The installed game build is not supported by these rules')
  if(!context.seasonId||context.seasonId!==rules.seasonId)reasons.push('The current season is not established by these rules')
  if(context.rulesetId&&context.rulesetId!==rules.id)reasons.push('A different ruleset was requested')
  if(rules.regions.length&&(!context.region||!rules.regions.includes(context.region.toLowerCase())))reasons.push('The region is not supported by these rules')
  return reasons
}
export function inspectSeasonRulesets(catalog:SeasonRulesCatalog,context:EvaluationContext){return catalog.rulesets.map(ruleset=>({ruleset,reasons:rulesetRejectionReasons(ruleset,context)}))}
export function resolveSeasonRuleset(catalog:SeasonRulesCatalog,context:EvaluationContext):SeasonRuleset|null {
  const parsed=seasonRulesCatalogSchema.parse(catalog)
  const eligible=inspectSeasonRulesets(parsed,context).filter(entry=>!entry.reasons.length)
  return eligible.length===1?eligible[0]!.ruleset:null
}
