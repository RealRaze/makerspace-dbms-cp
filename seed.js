const mysql = require('mysql2/promise');
require('dotenv').config();

const pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'makerspace'
});

async function seed() {
    try {
        console.log("Starting massive data seed...");
        
        // Generate 60 Hardware Items
        const hardwarePrefixes = ['Raspberry Pi', 'Arduino', 'ESP32', 'LiDAR Sensor', 'Servo Motor', 'OLED Display', 'LiPo Battery', 'Jumper Cable', 'Bluetooth Module', 'Rover Chassis', 'Jetson', 'Breadboard'];
        const hardwareSuffixes = ['Pro', 'Max', 'Mini', 'Lite', 'V2', 'V3', 'Kit', 'Pack', 'Ultimate', 'Basic'];
        
        for (let i = 0; i < 60; i++) {
            const name = `${hardwarePrefixes[Math.floor(Math.random() * hardwarePrefixes.length)]} ${hardwareSuffixes[Math.floor(Math.random() * hardwareSuffixes.length)]} - Model ${Math.floor(Math.random() * 1000)}`;
            const stock = Math.floor(Math.random() * 50) + 5;
            await pool.query('INSERT INTO Hardware_Vault (Item_Name, Total_Stock, Current_Available) VALUES (?, ?, ?)', [name, stock, stock]);
        }
        console.log("Added 60 hardware parts.");
        
        // Generate 30 Students
        const skills = ['React', 'Vue', 'Node.js', 'Python', 'C++', 'Embedded C', 'ROS2', 'Computer Vision', 'Machine Learning', 'CAD Design', '3D Printing'];
        const firstNames = ['James', 'Mary', 'Robert', 'Patricia', 'John', 'Jennifer', 'Michael', 'Linda', 'David', 'Elizabeth', 'William', 'Barbara', 'Richard', 'Susan', 'Joseph', 'Jessica', 'Anmol', 'Karan', 'Alex', 'Taylor'];
        const lastNames = ['Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Garcia', 'Miller', 'Davis', 'Rodriguez', 'Martinez', 'Lee', 'Chen', 'Patel', 'Kumar'];
        
        for (let i = 0; i < 30; i++) {
            const name = `${firstNames[Math.floor(Math.random() * firstNames.length)]} ${lastNames[Math.floor(Math.random() * lastNames.length)]}`;
            const skill = skills[Math.floor(Math.random() * skills.length)];
            const available = Math.random() > 0.2; // 80% chance to be true
            await pool.query('INSERT INTO Students (Name, Primary_Skill, Availability_Status) VALUES (?, ?, ?)', [name, skill, available]);
        }
        console.log("Added 30 students.");

        // Generate 20 Projects
        const projAdjectives = ['Autonomous', 'Smart', 'AI-Powered', 'IoT', 'Automated', 'Remote', 'Wireless', 'Robotic', 'Self-Driving', 'Cloud-Connected'];
        const projNouns = ['Drone', 'Rover', 'Greenhouse', 'Arm', 'Submarine', 'Weather Station', 'Security System', 'Dispenser', 'Robot Dog', 'Turret'];
        
        for (let i = 0; i < 20; i++) {
            const name = `${projAdjectives[Math.floor(Math.random() * projAdjectives.length)]} ${projNouns[Math.floor(Math.random() * projNouns.length)]}`;
            const skill = skills[Math.floor(Math.random() * skills.length)];
            const creatorId = Math.floor(Math.random() * 30) + 1; // 1 to 30
            await pool.query('INSERT INTO Active_Projects (Project_Name, Missing_Skill_Needed, Creator_ID) VALUES (?, ?, ?)', [name, skill, creatorId]);
        }
        console.log("Added 20 projects.");

        // Add some overdue checkouts to make the overdue section populate
        const dateSub = (days) => {
            const d = new Date();
            d.setDate(d.getDate() - days);
            return d.toISOString().split('T')[0];
        };
        
        for (let i = 0; i < 5; i++) {
            const studentId = Math.floor(Math.random() * 30) + 1;
            const itemId = Math.floor(Math.random() * 60) + 1;
            const dueDate = dateSub(Math.floor(Math.random() * 10) + 1); // Overdue by 1-10 days
            
            try {
                // The trigger requires the item to be in stock, which it is since we just set it
                await pool.query('INSERT INTO Checkouts (Student_ID, Item_ID, Due_Date, Return_Status) VALUES (?, ?, ?, FALSE)', [studentId, itemId, dueDate]);
            } catch(e) {
                // Ignore if stock goes to 0 randomly
            }
        }
        console.log("Added 5 overdue checkouts.");

        console.log("Seed complete! Please refresh the dashboard.");
        process.exit(0);
    } catch (err) {
        console.error("Error seeding:", err);
        process.exit(1);
    }
}
seed();
