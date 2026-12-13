const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    password: {
      type: String,
      required: true,
      minlength: 6,
    },

    passwordResetTokenHash: {
      type: String,
      select: false,
    },

    passwordResetExpires: {
      type: Date,
      select: false,
    },

    passwordResetSentAt: {
      type: Date,
      select: false,
    },

    role: {
      type: String,
      enum: ['student', 'entrepreneur', 'admin'],
      default: 'student',
    },

    // VENTRA onboarding information
    onboarding: {
      completed: {
        type: Boolean,
        default: false,
      },
      answers: {
        type: mongoose.Schema.Types.Mixed,
        default: {},
      },
    },

    // VENTRA user data
    businessData: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },

    learningData: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },

    buildData: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },

    profitLabData: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },

    marketData: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },

    founderAccess: {
      type: Boolean,
      default: false,
    },

    // Subscription information
    isSubscribed: {
      type: Boolean,
      default: false,
    },

    subscriptionReference: {
      type: String,
      default: null,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);
  
