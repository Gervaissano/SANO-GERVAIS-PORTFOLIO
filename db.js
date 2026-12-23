
const oracledb = require('oracledb');

oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;

const dbConfig = {
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    connectString: process.env.DB_CONNECT_STRING
};

// Initialize and test Oracle connection
async function init() {
    let connection;

    try {
        connection = await oracledb.getConnection(dbConfig);

        console.log('Oracle Database connected successfully!');

    } catch (error) {
        console.error('Oracle Database connection failed:', error);
        throw error;

    } finally {
        if (connection) {
            await connection.close();
        }
    }
}

// Execute SQL queries
async function query(sql, binds = {}, options = {}) {
    let connection;

    try {
        connection = await oracledb.getConnection(dbConfig);

        const result = await connection.execute(
            sql,
            binds,
            {
                autoCommit: true,
                ...options
            }
        );

        return result;

    } finally {
        if (connection) {
            await connection.close();
        }
    }
}

module.exports = {
    init,
    query
};
