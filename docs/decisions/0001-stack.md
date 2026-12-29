# 1. Same stack as Family planner, separate resources

Date: 2026-12-29. Status: accepted.

**Decision.** One Cloudflare Worker with D1, KV and R2, managed by OpenTofu, in the same Cloudflare account
as Family planner but sharing none of its resources.

**Why.** Known, free at this size, and nothing to maintain. A separate database keeps the household's budget
and calendar out of the neighbours' reach, and a mistake here cannot break the family app.

**Trade-offs.** The free plan's daily limits are shared. The deployment token could change Family planner's
resources too, so this repository stays private.
