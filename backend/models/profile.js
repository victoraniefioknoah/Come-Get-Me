// Stores member questionnaire answers separately from account credentials.
const mongoose = require('mongoose');

function stringList(maxItems, maxLength) {
  return {
    type: [{ type: String, trim: true, maxlength: maxLength }],
    default: [],
    validate: (values) => values.length <= maxItems,
  };
}

const geoPointSchema = new mongoose.Schema({
  type: { type: String, enum: ['Point'], required: true },
  coordinates: {
    type: [{ type: Number }],
    required: true,
    validate: (values) => values.length === 2
      && Number.isFinite(values[0]) && values[0] >= -180 && values[0] <= 180
      && Number.isFinite(values[1]) && values[1] >= -90 && values[1] <= 90,
  },
}, { _id: false, id: false });

const profileSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
    index: true,
  },
  birthDate: {
    type: Date,
    validate: {
      validator(value) {
        if (value == null) return true;
        const today = new Date();
        const age = today.getUTCFullYear() - value.getUTCFullYear()
          - (today.getUTCMonth() < value.getUTCMonth()
            || (today.getUTCMonth() === value.getUTCMonth() && today.getUTCDate() < value.getUTCDate()) ? 1 : 0);
        return age >= 18 && age <= 100;
      },
      message: 'Members must be between 18 and 100 years old.',
    },
  },
  gender: { type: String, trim: true, maxlength: 40, default: '' },
  genderShown: { type: Boolean, default: true },
  ethnicity: { type: String, trim: true, maxlength: 60, default: '' },
  interestedIn: stringList(5, 40),
  relationshipGoals: stringList(7, 40),
  relationshipStatus: { type: String, trim: true, maxlength: 40, default: '' },
  city: { type: String, trim: true, maxlength: 100, default: '' },
  country: { type: String, trim: true, maxlength: 100, default: '' },
  region: { type: String, trim: true, maxlength: 100, default: '' },
  locationLatitude: { type: Number, min: -90, max: 90, default: undefined, select: false },
  locationLongitude: { type: Number, min: -180, max: 180, default: undefined, select: false },
  ipLocationLatitude: { type: Number, min: -90, max: 90, default: undefined, select: false },
  ipLocationLongitude: { type: Number, min: -180, max: 180, default: undefined, select: false },
  location: {
    type: geoPointSchema,
    default: undefined,
    select: false,
  },
  locationSource: {
    type: String,
    enum: ['postal', 'city', 'region', 'ip', 'saved'],
    default: undefined,
    select: false,
  },
  postalCode: { type: String, trim: true, maxlength: 20, default: '' },
  countryOfOrigin: { type: String, trim: true, maxlength: 100, default: '' },
  languages: stringList(12, 40),
  heightCm: { type: Number, min: 120, max: 230, default: null },
  bodyType: { type: String, trim: true, maxlength: 40, default: '' },
  eyeColor: { type: String, trim: true, maxlength: 40, default: '' },
  hairColor: { type: String, trim: true, maxlength: 40, default: '' },
  smoking: { type: String, trim: true, maxlength: 30, default: '' },
  drinking: { type: String, trim: true, maxlength: 30, default: '' },
  exercise: { type: String, trim: true, maxlength: 30, default: '' },
  hasChildren: { type: Boolean, default: null },
  childrenAllAdults: { type: Boolean, default: false },
  wantsChildren: { type: String, trim: true, maxlength: 40, default: '' },
  pets: { type: String, trim: true, maxlength: 40, default: '' },
  longestRelationshipYears: { type: Number, min: 0, max: 80, default: null },
  preferredSmoking: { type: String, trim: true, maxlength: 40, default: '' },
  dateOthersWithChildren: { type: String, trim: true, maxlength: 40, default: '' },
  drugUse: { type: String, trim: true, maxlength: 40, default: '' },
  vehicleOwnership: { type: String, trim: true, maxlength: 40, default: '' },
  parentsMaritalStatus: { type: String, trim: true, maxlength: 60, default: '' },
  siblingCount: { type: Number, min: 0, max: 20, default: null },
  birthOrder: { type: String, trim: true, maxlength: 30, default: '' },
  interests: stringList(10, 30),
  personalityTypes: stringList(10, 40),
  headline: { type: String, trim: true, maxlength: 80, default: '' },
  bio: { type: String, trim: true, default: '' },
  talkAbout: { type: String, trim: true, maxlength: 500, default: '' },
  personalityDescription: { type: String, trim: true, maxlength: 300, default: '' },
  socialPreference: { type: String, trim: true, maxlength: 30, default: '' },
  romantic: { type: String, trim: true, maxlength: 30, default: '' },
  goingOutPreference: { type: String, trim: true, maxlength: 40, default: '' },
  whatMakesHappy: { type: String, trim: true, maxlength: 240, default: '' },
  idealWeekend: { type: String, trim: true, maxlength: 240, default: '' },
  partnerAgeMin: { type: Number, min: 18, max: 100, default: null },
  partnerAgeMax: { type: Number, min: 18, max: 100, default: null },
  distanceKm: { type: Number, min: 1, max: 5000, default: null },
  partnerQualities: stringList(10, 40),
  partnerPersonality: { type: String, trim: true, maxlength: 300, default: '' },
  relationshipPriorities: stringList(12, 40),
  educationLevel: { type: String, trim: true, maxlength: 60, default: '' },
  occupation: { type: String, trim: true, maxlength: 100, default: '' },
  industry: { type: String, trim: true, maxlength: 100, default: '' },
  incomeBracket: { type: String, trim: true, maxlength: 40, default: '' },
  religion: { type: String, trim: true, maxlength: 60, default: '' },
  secondLanguage: { type: String, trim: true, maxlength: 40, default: '' },
  photoUrl: {
    type: String,
    default: '',
    validate: (value) => !value
      || /^https:\/\//i.test(value)
      || /^\/api\/profiles\/[a-f\d]{24}\/photos\/\d{1,2}$/i.test(value),
  },
  photoFileNames: {
    type: [{ type: String, maxlength: 80 }],
    default: [],
    validate: (values) => values.length <= 6,
  },
  localTestProfile: { type: Boolean, default: false },
  discoverable: { type: Boolean, default: true },
  emailNotifications: { type: Boolean, default: false },
  emailMatchNotifications: { type: Boolean, default: undefined },
  emailMessageNotifications: { type: Boolean, default: undefined },
  emailActivityUpdates: { type: Boolean, default: undefined },
  emailMarketing: { type: Boolean, default: undefined },
  inAppNotifications: { type: Boolean, default: true },
  notificationPreferences: {
    push: {
      postReactions: { type: Boolean, default: true },
      comments: { type: Boolean, default: true },
      commentLikes: { type: Boolean, default: true },
      replies: { type: Boolean, default: true },
      mentions: { type: Boolean, default: true },
    },
    email: {
      postReactionsDigest: { type: Boolean, default: false },
      comments: { type: Boolean, default: false },
      commentLikesDigest: { type: Boolean, default: false },
      replies: { type: Boolean, default: false },
      mentions: { type: Boolean, default: false },
    },
  },
  onboardingStep: { type: Number, min: 2, max: 18 },
  onboardingComplete: { type: Boolean },
  meetMeTutorialCompleted: { type: Boolean, default: false },
  faceVerifiedAt: { type: Date, default: null },
  identityVerificationConsentAt: { type: Date, default: null, select: false },
  identityVerificationStatus: {
    type: String,
    enum: ['not_started', 'pending', 'approved', 'rejected', 'expired'],
    default: 'not_started',
  },
  identityVerificationSubmittedAt: { type: Date, default: null },
  identityVerificationReviewedAt: { type: Date, default: null },
  identityVerificationReviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    select: false,
  },
  identityVerificationReason: {
    type: String,
    enum: ['', 'unclear_images', 'details_not_matching', 'unsupported_documents', 'expired_documents'],
    default: '',
  },
  termsAcceptedAt: { type: Date },
  communityPledgeAcceptedAt: { type: Date },
}, { timestamps: true });

profileSchema.index({ location: '2dsphere' });

module.exports = mongoose.model('Profile', profileSchema);
