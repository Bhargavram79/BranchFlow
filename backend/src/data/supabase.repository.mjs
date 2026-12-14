export async function readBranchData(pool, requestedBranchId) {
  const [branchesResult, branchResult] = await Promise.all([
    pool.query(
      "select id, name, region from public.branches where active = true order by name",
    ),
    pool.query(
      "select id, name, region from public.branches where id = $1 and active = true",
      [requestedBranchId],
    ),
  ]);
  const branch = branchResult.rows[0];
  if (!branch) return null;

  const [queuesResult, staffResult, arrivalsResult, feedbackResult, appointmentsResult, visitsResult] =
    await Promise.all([
      pool.query(
        `with queue_now as (
          select service_code,
            count(*) filter (where status = 'waiting')::int as waiting,
            avg(extract(epoch from (coalesce(called_at, now()) - issued_at)) / 60.0)
              filter (where status in ('waiting', 'called', 'serving')) as average_wait
          from public.queue_tokens
          where branch_id = $1
            and issued_at >= date_trunc('day', now())
            and status in ('waiting', 'called', 'serving')
          group by service_code
        ), current_staff as (
          select skill.service_code,
            count(distinct roster.id) filter (where roster.availability = 'available')::int as staff_count
          from public.staff_roster roster
          join public.staff_skills skill on skill.staff_id = roster.id
          where roster.branch_id = $1 and roster.shift_start <= now()
            and roster.shift_end > now() and roster.availability != 'absent'
          group by skill.service_code
        ), service_times as (
          select token.service_code,
            avg(extract(epoch from (token.completed_at - token.service_started_at)) / 60.0) as average_service_minutes
          from public.queue_tokens token
          where token.branch_id = $1 and token.status = 'completed'
            and token.completed_at >= now() - interval '30 days'
            and token.service_started_at is not null
          group by token.service_code
        )
        select category.code, category.display_name as service,
          coalesce(queue_now.waiting, 0)::int as waiting,
          coalesce(round(queue_now.average_wait)::int, 0) as average_wait_minutes,
          coalesce(current_staff.staff_count, 0)::int as staff_count,
          greatest(0, round(coalesce(current_staff.staff_count, 0) * 60.0 /
            coalesce(nullif(service_times.average_service_minutes, 0), 10))::int) as hourly_capacity,
          case category.code when 'teller' then 10 when 'loans' then 20
            when 'account_services' then 15 else 15 end as target_wait_minutes
        from public.service_categories category
        left join queue_now on queue_now.service_code = category.code
        left join current_staff on current_staff.service_code = category.code
        left join service_times on service_times.service_code = category.code
        order by category.display_name`,
        [branch.id],
      ),
      pool.query(
        `select roster.staff_ref, category.display_name as service
         from public.staff_roster roster
         join public.staff_skills skill on skill.staff_id = roster.id
         join public.service_categories category on category.code = skill.service_code
         where roster.branch_id = $1 and roster.availability = 'available'
           and roster.shift_start <= now() and roster.shift_end > now()
         order by roster.staff_ref`,
        [branch.id],
      ),
      pool.query(
        `select date_trunc('day', visit.arrival_hour) as day,
          extract(hour from visit.arrival_hour)::int as hour,
          category.display_name as service, visit.arrivals
         from public.hourly_branch_arrivals visit
         join public.service_categories category on category.code = visit.service_code
         where visit.branch_id = $1
           and visit.arrival_hour >= now() - interval '14 days'
         order by visit.arrival_hour`,
        [branch.id],
      ),
      pool.query(
        `select redacted_comment
         from public.feedback
         where branch_id = $1 and received_at >= now() - interval '30 days'
           and redacted_comment is not null
         order by received_at desc limit 500`,
        [branch.id],
      ),
      pool.query(
        `select count(*) filter (where status in ('booked', 'arrived', 'completed'))::int as scheduled,
          count(*) filter (where status = 'no_show')::int as no_shows
         from public.appointments
         where branch_id = $1 and scheduled_at >= date_trunc('day', now())
           and scheduled_at < date_trunc('day', now()) + interval '1 day'`,
        [branch.id],
      ),
      pool.query(
        `select count(*)::int as visits
         from public.branch_visits
         where branch_id = $1 and arrived_at >= date_trunc('day', now())
           and arrived_at < date_trunc('day', now()) + interval '1 day'`,
        [branch.id],
      ),
    ]);

  const staffById = new Map();
  for (const row of staffResult.rows) {
    const member = staffById.get(row.staff_ref) || {
      id: row.staff_ref,
      skills: [],
      available: true,
    };
    member.skills.push(row.service);
    staffById.set(row.staff_ref, member);
  }
  const appointments = appointmentsResult.rows[0] || { scheduled: 0, no_shows: 0 };
  return {
    branch,
    branches: branchesResult.rows,
    queues: queuesResult.rows.map((row) => ({
      service: row.service,
      waiting: Number(row.waiting),
      averageWaitMinutes: Number(row.average_wait_minutes),
      staffCount: Number(row.staff_count),
      hourlyCapacity: Number(row.hourly_capacity),
      targetWaitMinutes: Number(row.target_wait_minutes),
    })),
    staff: [...staffById.values()],
    arrivals: arrivalsResult.rows.map((row) => ({
      hour: Number(row.hour),
      arrivals: Number(row.arrivals),
      service: row.service,
      bucket: row.day instanceof Date ? row.day.toISOString() : String(row.day),
    })),
    feedback: feedbackResult.rows.map((row) => row.redacted_comment),
    appointments: {
      scheduled: Number(appointments.scheduled),
      noShows: Number(appointments.no_shows),
    },
    visitsToday: Number(visitsResult.rows[0]?.visits ?? 0),
  };
}
