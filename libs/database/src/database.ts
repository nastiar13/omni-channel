import mongoose from 'mongoose';

export const connectDatabase = async () => {
    const uri = process.env.MONGO_URI || 'mongodb://localhost:27017/omnichannel';

    try
    {
        await mongoose.connect(uri);
        console.log('Successfully connected to MongoDB');
    } catch (error)
    {
        console.error('Error connecting to MongoDB:', error);
        process.exit(1);
    }

    mongoose.connection.on('disconnected', () => {
        console.warn('MongoDB disconnected');
    });

    mongoose.connection.on('error', (err) => {
        console.error('MongoDB connection error:', err);
    });
};
