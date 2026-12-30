// 台账不随规则、归档、任务或授权清单迁移。文件改名也要查载荷。
export const reviewMark='keeper-private-review-v2'
export const helperMark='keeper-private-helpers-v1'
export const nightMark='keeper-private-night-v1'
export const localRecord=text=>text.includes(nightMark)||text.includes(reviewMark)||text.includes(helperMark)||
 /"(?:fromScope|toScope)"\s*:/.test(text)&&/"(?:fromRevision|affected|delta|ledger)"\s*:/.test(text)||
 /"localEvidenceOnly"\s*:\s*true/.test(text)&&/"(?:recorded|handoffs|reviewers|eventCount)"\s*:/.test(text)||
 /"(?:request|authority)"\s*:[\s\S]*?"(?:binding|events|previousToken)"\s*:|"(?:events|previousToken)"\s*:[\s\S]*?"(?:binding|request|authority)"\s*:|(?:^|[\\/])state[\\/](?:coordination|group-sources)[\\/]/i.test(text)||
 /"revision"\s*:\s*\d+/.test(text)&&/"evidence"\s*:\s*"[a-f0-9]{64}"/i.test(text)
