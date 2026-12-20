export interface EngineeringDepartmentSeed {
  code: string;
  name: string;
}

export interface EngineeringSubjectSpec {
  code: string;
  name: string;
  credits: number;
  departmentCode: string;
  semesterNumber: number;
  minAttendancePercent: number;
}

export const STANDARD_ENGINEERING_DEPARTMENTS: EngineeringDepartmentSeed[] = [
  { code: 'CSE', name: 'Computer Science & Engineering' },
  { code: 'ISE', name: 'Information Science & Engineering' },
  { code: 'ECE', name: 'Electronics & Communication Engineering' },
  { code: 'EEE', name: 'Electrical & Electronics Engineering' },
  { code: 'ME', name: 'Mechanical Engineering' },
  { code: 'CE', name: 'Civil Engineering' },
  { code: 'AIML', name: 'Artificial Intelligence & Machine Learning' },
  { code: 'AIDS', name: 'Artificial Intelligence & Data Science' },
  { code: 'CH', name: 'Chemical Engineering' },
  { code: 'BT', name: 'Biotechnology' },
  { code: 'AE', name: 'Aerospace Engineering' },
  { code: 'IEM', name: 'Industrial Engineering & Management' },
];

const FIRST_YEAR_SEMESTERS: Record<number, Array<{ name: string; credits: number }>> = {
  1: [
    { name: 'Engineering Mathematics I', credits: 4 },
    { name: 'Engineering Physics', credits: 4 },
    { name: 'Programming in C & Problem Solving', credits: 3 },
  ],
  2: [
    { name: 'Engineering Mathematics II', credits: 4 },
    { name: 'Engineering Chemistry', credits: 4 },
    { name: 'Python & Engineering Graphics', credits: 3 },
  ],
};

const DEPARTMENT_CURRICULA: Record<
  string,
  Record<number, Array<{ name: string; credits: number }>>
> = {
  CSE: {
    3: [
      { name: 'Data Structures & Algorithms', credits: 4 },
      { name: 'Digital Logic & Computer Organization', credits: 4 },
      { name: 'Discrete Mathematical Structures', credits: 3 },
    ],
    4: [
      { name: 'Design & Analysis of Algorithms', credits: 4 },
      { name: 'Operating Systems', credits: 4 },
      { name: 'Database Management Systems', credits: 4 },
    ],
    5: [
      { name: 'Computer Networks', credits: 4 },
      { name: 'Software Engineering & Project Management', credits: 3 },
      { name: 'Theory of Computation', credits: 4 },
    ],
    6: [
      { name: 'Compiler Design', credits: 4 },
      { name: 'Machine Learning', credits: 4 },
      { name: 'Cloud Computing & Distributed Systems', credits: 3 },
    ],
    7: [
      { name: 'Artificial Intelligence', credits: 4 },
      { name: 'Information & Network Security', credits: 3 },
      { name: 'Big Data Analytics', credits: 3 },
    ],
    8: [
      { name: 'Edge AI & Systems Capstone', credits: 3 },
      { name: 'Blockchain Architecture', credits: 3 },
      { name: 'Major Engineering Project', credits: 6 },
    ],
  },
  ISE: {
    3: [
      { name: 'Data Structures & Applications', credits: 4 },
      { name: 'Object Oriented Programming with Java', credits: 4 },
      { name: 'Analog & Digital Electronics', credits: 3 },
    ],
    4: [
      { name: 'Analysis & Design of Algorithms', credits: 4 },
      { name: 'Operating Systems', credits: 4 },
      { name: 'Database Management Systems', credits: 4 },
    ],
    5: [
      { name: 'Machine Learning & Pattern Recognition', credits: 4 },
      { name: 'Computer Networks & Security', credits: 4 },
      { name: 'Software Testing & Quality Assurance', credits: 3 },
    ],
    6: [
      { name: 'Full Stack Web Engineering', credits: 4 },
      { name: 'Data Mining & Warehousing', credits: 3 },
      { name: 'Unix System Programming', credits: 3 },
    ],
    7: [
      { name: 'Natural Language Processing', credits: 4 },
      { name: 'Cloud Native Microservices', credits: 3 },
      { name: 'Information Retrieval', credits: 3 },
    ],
    8: [
      { name: 'Enterprise Systems Integration', credits: 3 },
      { name: 'Cyber Forensics', credits: 3 },
      { name: 'Major Engineering Project', credits: 6 },
    ],
  },
  ECE: {
    3: [
      { name: 'Network Analysis', credits: 4 },
      { name: 'Analog Electronic Circuits', credits: 4 },
      { name: 'Digital System Design', credits: 4 },
    ],
    4: [
      { name: 'Signals & Systems', credits: 4 },
      { name: 'Microcontrollers & Embedded Systems', credits: 4 },
      { name: 'Control Systems', credits: 3 },
    ],
    5: [
      { name: 'Digital Signal Processing', credits: 4 },
      { name: 'Analog & Digital Communication', credits: 4 },
      { name: 'Electromagnetic Waves', credits: 3 },
    ],
    6: [
      { name: 'VLSI Design', credits: 4 },
      { name: 'Embedded Linux & RTOS', credits: 3 },
      { name: 'Antenna & Microwave Engineering', credits: 3 },
    ],
    7: [
      { name: 'Wireless & 5G Communication', credits: 4 },
      { name: 'CMOS Analog IC Design', credits: 3 },
      { name: 'Optical Fiber Communication', credits: 3 },
    ],
    8: [
      { name: 'IoT Hardware Architecture', credits: 3 },
      { name: 'Radar & Satellite Systems', credits: 3 },
      { name: 'Major Engineering Project', credits: 6 },
    ],
  },
  EEE: {
    3: [
      { name: 'Electric Circuit Analysis', credits: 4 },
      { name: 'Transformers & Generators', credits: 4 },
      { name: 'Analog Electronics', credits: 3 },
    ],
    4: [
      { name: 'Power Generation & Economics', credits: 4 },
      { name: 'Electrical Measurements & Instrumentation', credits: 3 },
      { name: 'Control Systems', credits: 4 },
    ],
    5: [
      { name: 'Power Electronics', credits: 4 },
      { name: 'Transmission & Distribution', credits: 4 },
      { name: 'Microcontrollers', credits: 3 },
    ],
    6: [
      { name: 'Power System Analysis', credits: 4 },
      { name: 'Electric Drives & Vehicles', credits: 3 },
      { name: 'High Voltage Engineering', credits: 3 },
    ],
    7: [
      { name: 'Smart Grid & Renewable Energy', credits: 4 },
      { name: 'Switchgear & Protection', credits: 3 },
      { name: 'Industrial Automation & PLC', credits: 3 },
    ],
    8: [
      { name: 'Energy Auditing & Management', credits: 3 },
      { name: 'FACTS & HVDC Systems', credits: 3 },
      { name: 'Major Engineering Project', credits: 6 },
    ],
  },
  ME: {
    3: [
      { name: 'Engineering Thermodynamics', credits: 4 },
      { name: 'Strength of Materials', credits: 4 },
      { name: 'Manufacturing Technology I', credits: 3 },
    ],
    4: [
      { name: 'Fluid Mechanics', credits: 4 },
      { name: 'Kinematics of Machinery', credits: 4 },
      { name: 'Applied Metallurgy & Materials', credits: 3 },
    ],
    5: [
      { name: 'Dynamics of Machinery', credits: 4 },
      { name: 'Heat & Mass Transfer', credits: 4 },
      { name: 'Machine Design I', credits: 4 },
    ],
    6: [
      { name: 'Finite Element Analysis', credits: 4 },
      { name: 'CAD/CAM & CNC Manufacturing', credits: 3 },
      { name: 'Turbo Machinery', credits: 3 },
    ],
    7: [
      { name: 'Mechatronics & Robotics', credits: 4 },
      { name: 'Refrigeration & Air Conditioning', credits: 3 },
      { name: 'Operations Research', credits: 3 },
    ],
    8: [
      { name: 'Additive Manufacturing', credits: 3 },
      { name: 'Electric & Hybrid Vehicle Mechanics', credits: 3 },
      { name: 'Major Engineering Project', credits: 6 },
    ],
  },
  CE: {
    3: [
      { name: 'Strength of Materials', credits: 4 },
      { name: 'Surveying & Geomatics', credits: 4 },
      { name: 'Building Materials & Construction', credits: 3 },
    ],
    4: [
      { name: 'Fluid Mechanics & Hydraulics', credits: 4 },
      { name: 'Structural Analysis I', credits: 4 },
      { name: 'Engineering Geology', credits: 3 },
    ],
    5: [
      { name: 'Design of Reinforced Concrete Structures', credits: 4 },
      { name: 'Geotechnical Engineering', credits: 4 },
      { name: 'Highway & Transportation Engineering', credits: 3 },
    ],
    6: [
      { name: 'Design of Steel Structures', credits: 4 },
      { name: 'Hydrology & Irrigation Engineering', credits: 3 },
      { name: 'Environmental Engineering', credits: 3 },
    ],
    7: [
      { name: 'Quantity Surveying & Estimation', credits: 3 },
      { name: 'Earthquake Resistant Structures', credits: 4 },
      { name: 'Remote Sensing & GIS', credits: 3 },
    ],
    8: [
      { name: 'Pre-stressed Concrete Design', credits: 3 },
      { name: 'Smart Urban Infrastructure', credits: 3 },
      { name: 'Major Engineering Project', credits: 6 },
    ],
  },
  AIML: {
    3: [
      { name: 'Data Structures & Algorithms', credits: 4 },
      { name: 'Linear Algebra & Probability for AI', credits: 4 },
      { name: 'Python for Data Engineering', credits: 3 },
    ],
    4: [
      { name: 'Database Management Systems', credits: 4 },
      { name: 'Operating Systems', credits: 4 },
      { name: 'Foundations of Artificial Intelligence', credits: 4 },
    ],
    5: [
      { name: 'Supervised & Unsupervised Machine Learning', credits: 4 },
      { name: 'Computer Vision', credits: 4 },
      { name: 'Knowledge Representation & Reasoning', credits: 3 },
    ],
    6: [
      { name: 'Deep Learning & Neural Networks', credits: 4 },
      { name: 'Natural Language Processing', credits: 4 },
      { name: 'Reinforcement Learning', credits: 3 },
    ],
    7: [
      { name: 'Generative AI & Foundation Models', credits: 4 },
      { name: 'MLOps & Scalable Deployment', credits: 3 },
      { name: 'AI Ethics & Governance', credits: 3 },
    ],
    8: [
      { name: 'Autonomous Agent Systems', credits: 3 },
      { name: 'Edge & TinyML', credits: 3 },
      { name: 'Major Engineering Project', credits: 6 },
    ],
  },
  AIDS: {
    3: [
      { name: 'Data Structures & Algorithms', credits: 4 },
      { name: 'Statistical Foundations for Data Science', credits: 4 },
      { name: 'Object Oriented Programming', credits: 3 },
    ],
    4: [
      { name: 'Database & NoSQL Systems', credits: 4 },
      { name: 'Data Wrangling & Visualization', credits: 3 },
      { name: 'Machine Learning Fundamentals', credits: 4 },
    ],
    5: [
      { name: 'Big Data Technologies (Spark & Kafka)', credits: 4 },
      { name: 'Time Series Forecasting', credits: 4 },
      { name: 'Cloud Data Warehousing', credits: 3 },
    ],
    6: [
      { name: 'Deep Learning Architectures', credits: 4 },
      { name: 'Applied NLP & Text Mining', credits: 4 },
      { name: 'Predictive Analytics', credits: 3 },
    ],
    7: [
      { name: 'Causal Inference & Experimentation', credits: 3 },
      { name: 'Recommender Systems', credits: 4 },
      { name: 'Data Privacy & Governance', credits: 3 },
    ],
    8: [
      { name: 'Real-Time Stream Analytics', credits: 3 },
      { name: 'Business Intelligence Systems', credits: 3 },
      { name: 'Major Engineering Project', credits: 6 },
    ],
  },
  CH: {
    3: [
      { name: 'Chemical Process Calculations', credits: 4 },
      { name: 'Fluid Mechanics for Chemical Engineers', credits: 4 },
      { name: 'Chemical Engineering Thermodynamics I', credits: 3 },
    ],
    4: [
      { name: 'Heat Transfer Operations', credits: 4 },
      { name: 'Mechanical Operations', credits: 4 },
      { name: 'Chemical Engineering Thermodynamics II', credits: 3 },
    ],
    5: [
      { name: 'Mass Transfer I', credits: 4 },
      { name: 'Chemical Reaction Engineering I', credits: 4 },
      { name: 'Process Instrumentation', credits: 3 },
    ],
    6: [
      { name: 'Mass Transfer II', credits: 4 },
      { name: 'Chemical Reaction Engineering II', credits: 4 },
      { name: 'Process Dynamics & Control', credits: 3 },
    ],
    7: [
      { name: 'Process Equipment Design', credits: 4 },
      { name: 'Petroleum & Petrochemical Engineering', credits: 3 },
      { name: 'Biochemical Engineering', credits: 3 },
    ],
    8: [
      { name: 'Process Safety & Hazard Analysis', credits: 3 },
      { name: 'Green Chemical Processes', credits: 3 },
      { name: 'Major Engineering Project', credits: 6 },
    ],
  },
  BT: {
    3: [
      { name: 'Biochemistry', credits: 4 },
      { name: 'Cell Biology & Genetics', credits: 4 },
      { name: 'Microbiology', credits: 3 },
    ],
    4: [
      { name: 'Molecular Biology', credits: 4 },
      { name: 'Bioprocess Calculations', credits: 4 },
      { name: 'Biophysical Techniques', credits: 3 },
    ],
    5: [
      { name: 'Genetic Engineering & rDNA Technology', credits: 4 },
      { name: 'Bioreactor Design & Kinetics', credits: 4 },
      { name: 'Immunology', credits: 3 },
    ],
    6: [
      { name: 'Bioinformatics & Computational Biology', credits: 4 },
      { name: 'Downstream Processing', credits: 4 },
      { name: 'Enzyme Technology', credits: 3 },
    ],
    7: [
      { name: 'Genomics & Proteomics', credits: 4 },
      { name: 'Pharmaceutical Biotechnology', credits: 3 },
      { name: 'Biosafety & Bioethics', credits: 3 },
    ],
    8: [
      { name: 'Synthetic Biology', credits: 3 },
      { name: 'Clinical Research & Regulatory Affairs', credits: 3 },
      { name: 'Major Engineering Project', credits: 6 },
    ],
  },
  AE: {
    3: [
      { name: 'Engineering Mechanics & Materials', credits: 4 },
      { name: 'Aerodynamics I', credits: 4 },
      { name: 'Aircraft Structural Mechanics', credits: 4 },
    ],
    4: [
      { name: 'Aerodynamics II', credits: 4 },
      { name: 'Aerospace Propulsion I', credits: 4 },
      { name: 'Flight Mechanics & Performance', credits: 3 },
    ],
    5: [
      { name: 'Gas Dynamics & Compressible Flow', credits: 4 },
      { name: 'Aircraft Structures II', credits: 4 },
      { name: 'Avionics & Navigation Systems', credits: 3 },
    ],
    6: [
      { name: 'Computational Fluid Dynamics', credits: 4 },
      { name: 'Rocket & Space Propulsion', credits: 4 },
      { name: 'Flight Stability & Control', credits: 3 },
    ],
    7: [
      { name: 'Orbital Mechanics & Spaceflight', credits: 4 },
      { name: 'Composite Aerospace Structures', credits: 3 },
      { name: 'UAV Design & Autonomy', credits: 3 },
    ],
    8: [
      { name: 'Hypersonic Aerodynamics', credits: 3 },
      { name: 'Aeroelasticity', credits: 3 },
      { name: 'Major Engineering Project', credits: 6 },
    ],
  },
  IEM: {
    3: [
      { name: 'Work Study & Ergonomics', credits: 4 },
      { name: 'Engineering Economy & Costing', credits: 4 },
      { name: 'Manufacturing Processes', credits: 3 },
    ],
    4: [
      { name: 'Operations Research I', credits: 4 },
      { name: 'Applied Statistics & Probability', credits: 4 },
      { name: 'Facilities Planning & Design', credits: 3 },
    ],
    5: [
      { name: 'Production & Operations Management', credits: 4 },
      { name: 'Total Quality Management', credits: 4 },
      { name: 'Supply Chain & Logistics', credits: 3 },
    ],
    6: [
      { name: 'Simulation & Modeling', credits: 4 },
      { name: 'Enterprise Resource Planning', credits: 3 },
      { name: 'Six Sigma & Lean Manufacturing', credits: 3 },
    ],
    7: [
      { name: 'Project Management & Finance', credits: 4 },
      { name: 'Human Factors Engineering', credits: 3 },
      { name: 'Industrial Analytics', credits: 3 },
    ],
    8: [
      { name: 'Industry 4.0 & Smart Factories', credits: 3 },
      { name: 'Decision Support Systems', credits: 3 },
      { name: 'Major Engineering Project', credits: 6 },
    ],
  },
};

export function getStandardEngineeringSubjects(): EngineeringSubjectSpec[] {
  const list: EngineeringSubjectSpec[] = [];
  for (const dept of STANDARD_ENGINEERING_DEPARTMENTS) {
    const deptSemMap = DEPARTMENT_CURRICULA[dept.code] ?? {};
    for (let sem = 1; sem <= 8; sem++) {
      const items =
        sem <= 2
          ? FIRST_YEAR_SEMESTERS[sem]
          : deptSemMap[sem] ?? [
              { name: `${dept.code} Core Paper I`, credits: 4 },
              { name: `${dept.code} Core Paper II`, credits: 4 },
              { name: `${dept.code} Applied Lab`, credits: 2 },
            ];
      items.forEach((item, idx) => {
        list.push({
          code: `22${dept.code}${sem}0${idx + 1}`,
          name: item.name,
          credits: item.credits,
          departmentCode: dept.code,
          semesterNumber: sem,
          minAttendancePercent: 75,
        });
      });
    }
  }
  return list;
}
