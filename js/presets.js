/**
 * Built-in Realistic Sample Resume + Job Posting Presets
 * Calibrated across 3 realistic score bands so users can immediately test
 * missing keyword insertion, synonym matching, and bullet quantification in the Live Editor.
 */

export const SAMPLE_PRESETS = [
  {
    id: 'soc-analyst-tailor',
    label: 'Cybersecurity SOC Analyst (70% — Ready for Live Tailoring)',
    roleTag: 'Cybersecurity',
    resumeText: `JORDAN MERCER
Denver, CO | jordan.mercer@email.com | (303) 555-0194 | linkedin.com/in/jordanmercer | github.com/jmercer-sec

SUMMARY
Detail-oriented Security Analyst with 3+ years of experience monitoring enterprise networks, triaging endpoint alerts, and automating threat investigations using Python and Splunk. Strong foundation in network defense, Active Directory hardening, and cross-functional incident coordination.

EXPERIENCE
Security Analyst | Crestline Financial Group | May 2023 – Present
- Monitored Splunk dashboards and CrowdStrike EDR alerts across 4,200+ corporate endpoints, cutting mean time to detect (MTTD) by 31%.
- Responsible for investigating phishing campaigns, isolating compromised hosts, and documenting root cause analysis for IT stakeholders.
- Automated indicator of compromise enrichment using Python and REST APIs, saving analysts 7 hours per week.
- Helped with vulnerability scanning sweeps using Nessus and coordinated patch remediation for high-severity CVEs.
- Tuned firewall rules (iptables and Palo Alto) and TCP/IP packet captures in Wireshark to block malicious C2 traffic.

IT & Network Support Specialist | PeakView Health Systems | Jun 2021 – Apr 2023
- Administered Active Directory user provisioning, Group Policy objects, and MFA rollouts for 850+ clinical staff.
- Resolved 45+ weekly ServiceNow tickets covering VPN connectivity, DNS/DHCP troubleshooting, and Linux server maintenance.
- Assisted in annual HIPAA security risk reviews and endpoint encryption audits.

PROJECTS
Automated PCAP Threat Triage Pipeline
- Built a Python and Bash CLI utility that parses Wireshark PCAP exports to flag anomalous DNS tunneling and TLS certificate mismatches.

EDUCATION
Bachelor of Science in Cybersecurity & Networking
Metropolitan State University of Denver | May 2021

SKILLS
Splunk, CrowdStrike (EDR), Wireshark, Nessus, Python, Bash, PowerShell, Active Directory, Linux, TCP/IP, Firewalls, Git, ServiceNow

CERTIFICATIONS
CompTIA Security+ | CompTIA Network+`,

    jdText: `Job Title: Security Operations Analyst
Location: Denver, CO (Hybrid)

About the Role
We are seeking a proactive Security Operations Analyst to join our 24x7 SOC team. You will lead alert triage, threat hunting, and incident response across hybrid cloud and enterprise infrastructure while mapping detections to industry frameworks.

Responsibilities
- Perform real-time SIEM alert triage and correlation using Splunk and Microsoft Sentinel across endpoints, cloud workloads, and network perimeters.
- Execute end-to-end Incident Response playbooks, digital forensics containment, and post-incident root cause analysis.
- Conduct proactive threat hunting mapped to the MITRE ATT&CK framework to uncover lateral movement and persistence.
- Partner via cross-functional collaboration with Infrastructure and Engineering teams on Vulnerability Management and CVE remediation.
- Author and tune detection rules for EDR/XDR platforms (CrowdStrike or Defender for Endpoint) and network firewalls.
- Automate repetitive SOC enrichment workflows using Python or PowerShell scripting.
- Maintain clear written and verbal communication through executive incident summaries and NIST CSF compliance documentation.

Required Qualifications
- Bachelor's degree in Cybersecurity, Computer Science, Information Technology, or equivalent practical experience.
- 3+ years of hands-on experience in SOC Operations, Incident Response, or Cyber Defense.
- Proficiency with SIEM platforms (Splunk or Microsoft Sentinel) and EDR tools.
- Working knowledge of MITRE ATT&CK, NIST CSF, TCP/IP networking, Active Directory, and packet analysis (Wireshark).
- Scripting experience in Python, Bash, or PowerShell.
- Active CompTIA Security+ or CySA+ certification.

Preferred Qualifications
- Experience securing AWS cloud environments and IAM policies.
- Familiarity with ISO 27001 or SOC 2 audit controls.
- CompTIA CySA+ or GIAC GCIH certification.

Equal Opportunity Employer: We celebrate diversity and are committed to creating an inclusive environment without regard to race, color, religion, gender identity, sexual orientation, national origin, disability, or veteran status. Benefits include 401(k) match, medical, dental, vision, and unlimited PTO.`
  },
  {
    id: 'fullstack-strong',
    label: 'Senior Full-Stack Engineer (94% — Benchmark High Match)',
    roleTag: 'Software Engineering',
    resumeText: `ELENA ROSTOVA
Seattle, WA | elena.rostova@email.com | (206) 555-0148 | linkedin.com/in/elenarostova | github.com/erostova

PROFESSIONAL SUMMARY
Senior Full-Stack Software Engineer with 6+ years of experience designing scalable cloud-native web applications, distributed microservices, and high-throughput REST and GraphQL APIs. Proven track record of technical leadership, mentoring engineers, and shipping accessible React and TypeScript products on AWS.

PROFESSIONAL EXPERIENCE
Senior Full-Stack Software Engineer | Northstar Commerce | Mar 2023 – Present
- Architected a multi-tenant order fulfillment platform using TypeScript, React, Next.js, and Node.js serving 180,000+ daily active users at 99.98% availability.
- Optimized PostgreSQL query plans and introduced Redis caching layers, reducing p95 REST API latency by 46% (from 310ms to 168ms).
- Led cross-functional collaboration with Product and UI/UX Design stakeholders to launch a WCAG-accessible checkout flow that increased conversion by 11.4%.
- Automated CI/CD pipelines via GitHub Actions, Docker, and Terraform on AWS (ECS & Kubernetes), cutting deployment lead time from 2 hours to 14 minutes.
- Mentored 4 mid-level engineers through architecture reviews, Playwright end-to-end testing standards, and sprint planning.

Full-Stack Software Engineer | Veridian Analytics | Jul 2020 – Feb 2023
- Engineered real-time telemetry dashboards in React, TypeScript, and GraphQL backed by Node.js microservices and PostgreSQL.
- Built event-driven ingestion workers with Apache Kafka and Docker processing 12M+ daily events with zero data loss.
- Increased unit and integration testing coverage from 48% to 89% using Vitest and Playwright, reducing production regressions by 54%.

EDUCATION
Bachelor of Science in Computer Science
University of Washington | Jun 2020

TECHNICAL SKILLS
Languages: TypeScript, JavaScript, Python, SQL, HTML5, CSS3
Frontend: React, Next.js, Redux, Web Accessibility (WCAG), Figma
Backend & Data: Node.js, Express.js, REST APIs, GraphQL, Microservices, PostgreSQL, Redis, Apache Kafka
Cloud & DevOps: AWS, Docker, Kubernetes, Terraform, CI/CD, GitHub Actions, Linux, Datadog
Testing & Methods: Vitest, Jest, Playwright, Agile / Scrum, System Design`,

    jdText: `Job Title: Senior Full-Stack Software Engineer
Location: Seattle, WA or Remote

Overview
Join our Core Platform Engineering group as a Senior Full-Stack Software Engineer building reliable, customer-facing web experiences and distributed backend services.

What You Will Do
- Design, build, and scale modern web applications using TypeScript, React, Next.js, and Node.js.
- Architect resilient REST APIs, GraphQL services, and microservices backed by PostgreSQL and Redis.
- Drive system design reviews, technical leadership, and mentorship across an Agile / Scrum engineering squad.
- Collaborate via cross-functional collaboration with Product Managers and designers to deliver accessible (WCAG) user interfaces.
- Own cloud infrastructure and CI/CD automation using AWS, Docker, Kubernetes, Terraform, and GitHub Actions.
- Uphold high engineering quality with automated unit testing and Playwright end-to-end testing.

Minimum Qualifications
- Bachelor's degree in Computer Science or equivalent software engineering experience.
- 5+ years of professional software development experience with JavaScript / TypeScript, React, and Node.js.
- Strong production experience with PostgreSQL, REST APIs, AWS, Docker, and CI/CD pipelines.
- Track record of analytical problem solving, mentorship, and written and verbal communication.

Bonus / Preferred
- Experience with GraphQL, Next.js, Redis, or Apache Kafka.
- Familiarity with Datadog observability and Kubernetes orchestration.`
  },
  {
    id: 'data-analyst-gaps',
    label: 'Product Data Analyst (32% — Needs Keywords & Hygiene Fixes)',
    roleTag: 'Data & Analytics',
    resumeText: `MARCUS VANCE
marcus.vance@email.com

ABOUT ME
I am a hardworking self-starter and team player looking for a data role where I can leverage my analytical skills and think outside the box.

WORK HISTORY
Business Operations Analyst | BrightPath Retail | 2023 - Present
- Worked on weekly sales spreadsheets in Excel and shared reports with managers.
- Responsible for pulling customer tables using SQL queries when requested by marketing.
- Helped build dashboards in Tableau for quarterly business reviews.
- Participated in meetings about website checkout funnel drop-offs.

Operations Associate | Metro Logistics | 2021 - 2023
- Handled inventory tracking spreadsheets and daily order reconciliation.
- Assisted with process improvement initiatives across regional warehouses.

ACADEMICS
B.A. in Economics, State University, 2021

TOOLS
SQL, Excel, Tableau, Python`,

    jdText: `Job Title: Product Data Analyst
Location: Austin, TX (Hybrid)

What You'll Bring
We are hiring a Product Data Analyst to turn behavioral product telemetry into actionable growth decisions.

Requirements
- Bachelor's degree in Economics, Statistics, Data Science, Computer Science, or related quantitative field.
- 3+ years of experience in product analytics, business intelligence, or data analytics.
- Advanced SQL proficiency and hands-on experience querying cloud data warehouses (Snowflake or BigQuery).
- Experience building transformation models with dbt and ETL data pipelines.
- Proficiency in Python (Pandas / NumPy) for statistical analysis and A/B testing experimentation.
- Track record of building executive KPI dashboards in Tableau or Power BI.
- Strong stakeholder management, cross-functional collaboration, and written and verbal communication.

Preferred Qualifications
- Familiarity with Google Analytics (GA4) and Git version control.
- Experience defining product OKRs and user funnel metrics.`
  }
];
